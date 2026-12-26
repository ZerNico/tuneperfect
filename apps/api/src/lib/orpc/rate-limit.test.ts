import { describe, expect, it } from "bun:test";

import { getClientIp, rateLimitSubject } from "./rate-limit";

describe("getClientIp", () => {
  it("uses the right-most x-forwarded-for entry (appended by the trusted proxy)", () => {
    const headers = new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8, 9.10.11.12" });

    expect(getClientIp(headers)).toBe("9.10.11.12");
  });

  it("ignores spoofed client-supplied entries on the left", () => {
    // Attacker sends X-Forwarded-For: fake; proxy appends the real IP.
    const headers = new Headers({ "x-forwarded-for": "totally-fake-ip, 203.0.113.7" });

    expect(getClientIp(headers)).toBe("203.0.113.7");
  });

  it("handles a single-entry header", () => {
    const headers = new Headers({ "x-forwarded-for": "203.0.113.7" });

    expect(getClientIp(headers)).toBe("203.0.113.7");
  });

  it("trims whitespace around entries", () => {
    const headers = new Headers({ "x-forwarded-for": " 1.2.3.4 ,  203.0.113.7 " });

    expect(getClientIp(headers)).toBe("203.0.113.7");
  });

  it("falls back to x-real-ip when x-forwarded-for is missing", () => {
    const headers = new Headers({ "x-real-ip": "198.51.100.4" });

    expect(getClientIp(headers)).toBe("198.51.100.4");
  });

  it("returns unknown when no forwarding headers are present", () => {
    expect(getClientIp(new Headers())).toBe("unknown");
    expect(getClientIp(undefined)).toBe("unknown");
  });
});

describe("rateLimitSubject", () => {
  it("treats a whole IPv6 network as one connection", () => {
    const expected = "2001:db8:1:2::/64";
    for (const ip of ["2001:db8:1:2:3:4:5:6", "2001:0DB8:0001:0002::1", "2001:db8:1:2::"]) {
      expect(rateLimitSubject(ip)).toBe(expected);
    }
    expect(rateLimitSubject("2001:db8:1:3::1")).not.toBe(expected);
    expect(rateLimitSubject("::1")).toBe("0:0:0:0::/64");
    expect(rateLimitSubject("fe80::1%en0")).toBe("fe80:0:0:0::/64");
  });

  it("leaves IPv4 alone, also inside IPv6", () => {
    expect(rateLimitSubject("203.0.113.7")).toBe("203.0.113.7");
    expect(rateLimitSubject("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("keeps what isn't an address", () => {
    expect(rateLimitSubject("unknown")).toBe("unknown");
    expect(rateLimitSubject("a:b")).toBe("a:b");
  });
});
