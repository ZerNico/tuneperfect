import fsp from "node:fs/promises";
import { SourceMap } from "node:module";
import path from "node:path";

import { parseStack, type RawFrame } from "@tuneperfect/error-report";

/** The bundled files as they appear in stacks, by the folder they're in. */
const BUNDLE = /(assets|dist-electron)[\\/]([\w-]+\.c?js)$/;

/** Maps frames of the packaged bundles to the original files. The maps are part of the app, so they always fit. */
export function createSourceMaps(folders: { assets: string; "dist-electron": string }) {
  const maps = new Map<string, Promise<SourceMap | null>>();

  const load = async (file: string) => {
    try {
      return new SourceMap(JSON.parse(await fsp.readFile(`${file}.map`, "utf8")) as never);
    } catch {
      return null;
    }
  };

  const bundleFile = (file: string) => {
    const [, folder, name] = BUNDLE.exec(file.replace(/[?#].*$/, "")) ?? [];
    return folder && name ? path.join(folders[folder as keyof typeof folders], name) : null;
  };

  return async (stack: string) => {
    const loaded = new Map<string, SourceMap | null>();
    for (const { file } of parseStack(stack)) {
      const bundle = bundleFile(file);
      if (!bundle || loaded.has(bundle)) continue;
      const map = maps.get(bundle) ?? load(bundle);
      maps.set(bundle, map);
      loaded.set(bundle, await map);
    }

    return (frame: RawFrame): RawFrame => {
      const entry = loaded.get(bundleFile(frame.file) ?? "")?.findEntry(frame.line - 1, frame.column - 1);
      if (!entry || !("originalSource" in entry) || !entry.originalSource) return frame;
      return { ...frame, file: entry.originalSource, line: entry.originalLine + 1, column: entry.originalColumn + 1 };
    };
  };
}
