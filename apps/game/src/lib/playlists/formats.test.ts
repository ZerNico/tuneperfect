import { describe, expect, it } from "vitest";

import {
  decodeText,
  dirname,
  formatOf,
  normalizePath,
  parseM3u,
  parseUpl,
  resolveEntryPath,
  sanitizeFileName,
  writeM3u,
  writeUpl,
} from "./formats";

const utf8 = (text: string) => new TextEncoder().encode(text);
const BOM = [0xef, 0xbb, 0xbf];

// Exactly what USDX's SavePlayList writes.
const USDX_FILE = [
  "######################################",
  "#Ultrastar Deluxe Playlist Format v1.0",
  "#Playlist Party with 2 Songs.",
  "######################################",
  "#Name: Party",
  "#FixedOrder: Off",
  "#Songs:",
  "ABBA : Dancing Queen",
  "Queen : Bohemian Rhapsody",
  "",
].join("\r\n");

describe("decodeText", () => {
  it("reads UTF-8 with and without a BOM", () => {
    expect(decodeText(utf8("Röyksopp : Ä"))).toBe("Röyksopp : Ä");
    expect(decodeText(new Uint8Array([...BOM, ...utf8("#Name: Ü")]))).toBe("#Name: Ü");
  });

  it("falls back to Windows-1252 for older files", () => {
    // "Die Ärzte : Schrei nach Liebe" with Ä as 0xC4, plus a curly quote (0x92).
    const bytes = new Uint8Array([...utf8("Die "), 0xc4, ...utf8("rzte : Don"), 0x92, ...utf8("t")]);
    expect(decodeText(bytes)).toBe("Die Ärzte : Don’t");
  });

  it("reads UTF-16 with a BOM", () => {
    const text = "#Name: Ö";
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes.set([0xff, 0xfe]);
    for (let i = 0; i < text.length; i++) bytes[2 + i * 2] = text.charCodeAt(i);
    expect(decodeText(bytes)).toBe(text);
  });
});

describe("parseUpl", () => {
  it("reads a file USDX wrote", () => {
    expect(parseUpl(USDX_FILE)).toEqual({
      name: "Party",
      songs: [
        { artist: "ABBA", title: "Dancing Queen" },
        { artist: "Queen", title: "Bohemian Rhapsody" },
      ],
    });
  });

  it("handles a BOM, mixed line endings, blank lines, comments and case", () => {
    const text =
      "\uFEFF#name:  Road Trip \n\n# just a comment\r\n#SONGS:\rOasis : Wonderwall\n\n   \n#FIXEDORDER: on\n";
    expect(parseUpl(text)).toEqual({ name: "Road Trip", songs: [{ artist: "Oasis", title: "Wonderwall" }] });
  });

  it("reads a BOM before the name command", () => {
    const text = decodeText(new Uint8Array([...BOM, ...utf8("#Name: Mit BOM\r\nA : B\r\n")]));
    expect(parseUpl(text).name).toBe("Mit BOM");
  });

  it("accepts odd spacing around the separator", () => {
    const text = "A-ha:Take On Me\nThe Killers   :   Mr. Brightside\n  Toto :Africa  \nNo separator here\n";
    expect(parseUpl(text).songs).toEqual([
      { artist: "A-ha", title: "Take On Me" },
      { artist: "The Killers", title: "Mr. Brightside" },
      { artist: "Toto", title: "Africa" },
    ]);
  });

  it("keeps a title that contains a colon", () => {
    expect(parseUpl("John Williams : Star Wars : Main Title\nFoo : Bar: Baz\n").songs).toEqual([
      { artist: "John Williams", title: "Star Wars : Main Title" },
      { artist: "Foo", title: "Bar: Baz" },
    ]);
  });

  it("prefers ' : ' so an artist with a colon survives", () => {
    expect(parseUpl("Re:Mix : Song\n").songs).toEqual([{ artist: "Re:Mix", title: "Song" }]);
  });

  it("reads latin1 umlauts", () => {
    const bytes = new Uint8Array([
      ...utf8("#Name: Gr"),
      0xfc,
      ...utf8("n\r\nDie "),
      0xc4,
      ...utf8("rzte : M"),
      0xe4,
      ...utf8("nner\r\n"),
    ]);
    expect(parseUpl(decodeText(bytes))).toEqual({
      name: "Grün",
      songs: [{ artist: "Die Ärzte", title: "Männer" }],
    });
  });

  it("has no name without a #Name command", () => {
    expect(parseUpl("A : B").name).toBeUndefined();
  });
});

describe("writeUpl", () => {
  it("writes what USDX writes, in CRLF without a BOM", () => {
    const text = writeUpl("Party", [
      { artist: "ABBA", title: "Dancing Queen" },
      { artist: "Queen", title: "Bohemian Rhapsody" },
    ]);
    expect(text).toBe(USDX_FILE.replace("#FixedOrder: Off", "#FixedOrder: On"));
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
  });

  it("keeps every value on its line", () => {
    const text = writeUpl("Two\nLines", [{ artist: "A\r\nB", title: "C" }]);
    expect(parseUpl(text)).toEqual({ name: "Two Lines", songs: [{ artist: "A B", title: "C" }] });
  });

  it("round trips", () => {
    const songs = [
      { artist: "Die Ärzte", title: "Männer" },
      { artist: "John Williams", title: "Star Wars : Main Title" },
      { artist: "Sigur Rós", title: "Hoppípolla" },
    ];
    expect(parseUpl(decodeText(utf8(writeUpl("Grün", songs))))).toEqual({ name: "Grün", songs });
  });
});

describe("parseM3u", () => {
  it("reads paths with and without EXTINF", () => {
    const text = [
      "#EXTM3U",
      "#EXTINF:215,Queen - Bohemian Rhapsody",
      "/music/Queen - Bohemian Rhapsody/song.txt",
      "",
      "relative/ABBA/abba.txt",
      '#EXTINF:-1 tvg-id="x",No dash',
      "C:\\Songs\\Oasis\\Oasis - Wonderwall.mp3",
      "file:///home/me/Songs/a%20b/c.txt",
    ].join("\r\n");
    expect(parseM3u(text)).toEqual([
      { path: "/music/Queen - Bohemian Rhapsody/song.txt", song: { artist: "Queen", title: "Bohemian Rhapsody" } },
      { path: "relative/ABBA/abba.txt" },
      { path: "C:\\Songs\\Oasis\\Oasis - Wonderwall.mp3" },
      { path: "/home/me/Songs/a b/c.txt" },
    ]);
  });

  it("reads a Windows file URL", () => {
    expect(parseM3u("file:///C:/Songs/x.txt")[0]!.path).toBe("C:/Songs/x.txt");
  });
});

describe("writeM3u", () => {
  it("writes an EXTM3U with EXTINF lines and round trips", () => {
    const songs = [
      { artist: "Queen", title: "Bohemian Rhapsody", path: "/music/Queen/song.txt" },
      { artist: "Die Ärzte", title: "Männer", path: "C:\\Songs\\Ärzte\\song.txt" },
    ];
    const text = writeM3u(songs);
    expect(text).toBe(
      "#EXTM3U\n#EXTINF:-1,Queen - Bohemian Rhapsody\n/music/Queen/song.txt\n#EXTINF:-1,Die Ärzte - Männer\nC:\\Songs\\Ärzte\\song.txt\n",
    );
    expect(parseM3u(text)).toEqual(songs.map(({ path, ...song }) => ({ path, song })));
  });
});

describe("paths", () => {
  it("normalizes both separators", () => {
    expect(normalizePath("/a/./b/../c//d/")).toBe("/a/c/d");
    expect(normalizePath("C:\\Songs\\..\\Music\\x.txt")).toBe("C:/Music/x.txt");
    expect(normalizePath("\\\\server\\share\\x")).toBe("//server/share/x");
    expect(dirname("/a/b.txt")).toBe("/a");
    expect(dirname("/b.txt")).toBe("/");
  });

  it("resolves relative entries against the playlist's folder", () => {
    expect(resolveEntryPath("../Songs/a/a.txt", "/home/me/Lists/party.m3u")).toBe("/home/me/Songs/a/a.txt");
    expect(resolveEntryPath("a\\a.txt", "C:\\Lists\\party.m3u8")).toBe("C:/Lists/a/a.txt");
    expect(resolveEntryPath("/abs/a.txt", "/home/me/party.m3u")).toBe("/abs/a.txt");
    expect(resolveEntryPath("song.txt", "/list.m3u")).toBe("/song.txt");
    expect(resolveEntryPath("D:\\x.txt", "C:\\Lists\\party.m3u")).toBe("D:/x.txt");
  });
});

describe("file names", () => {
  it("knows the formats", () => {
    expect(formatOf("/x/Party.UPL")).toBe("upl");
    expect(formatOf("a.m3u")).toBe("m3u");
    expect(formatOf("a.m3u8")).toBe("m3u");
    expect(formatOf("a.txt")).toBeUndefined();
    expect(formatOf("upl")).toBeUndefined();
  });

  it("sanitizes playlist names", () => {
    expect(sanitizeFileName("AC/DC: Best?")).toBe("AC_DC_ Best_");
    expect(sanitizeFileName("  ...hidden. ")).toBe("hidden");
    expect(sanitizeFileName("")).toBe("playlist");
    expect(sanitizeFileName("CON")).toBe("CON_playlist");
    expect(sanitizeFileName("con.mix")).toBe("con_playlist.mix");
    expect(sanitizeFileName("Grün & Blau")).toBe("Grün & Blau");
  });
});
