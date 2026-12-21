import { QueryClient } from "@tanstack/solid-query";
import { afterEach, expect, it, vi } from "vitest";

import { type Reply, sessionApi, turn } from "../test/session-api";
import { sessionQueryOptions } from "./auth";

const getMe = vi.hoisted(() => vi.fn());
vi.mock("./orpc", () => ({ client: { user: { getMe: { call: getMe } } } }));
const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const options = sessionQueryOptions();

afterEach(() => {
  cache.clear();
  getMe.mockReset();
});

it("retains the current session on a failed refresh, then recovers on the next refetch", async () => {
  const api = sessionApi((path, n) =>
    path === "auth/refreshToken" ? (n === 1 ? "offline" : "ok") : n === 2 || n === 3 ? "unauthorized" : "ok",
  );
  getMe.mockImplementation(api.client.user.getMe);
  const known = await cache.fetchQuery(options);
  await expect(cache.fetchQuery(options)).rejects.toThrow("offline");
  expect(cache.getQueryData(options.queryKey)).toEqual(known);
  expect(await cache.fetchQuery(options)).toEqual(known);
  expect(api.expirations()).toBe(0);
});

it("returns a signed-out session when the server rejects the refresh", async () => {
  const api = sessionApi(() => "unauthorized");
  getMe.mockImplementation(api.client.user.getMe);
  expect(await cache.fetchQuery(options)).toBeNull();
  expect(api.expirations()).toBe(1);
});

it("a late getMe cannot repopulate the cache after sign-out", async () => {
  const late = Promise.withResolvers<Reply>();
  const api = sessionApi((path) => (path === "user/getMe" ? late.promise : "ok"));
  getMe.mockImplementation(api.client.user.getMe);
  const pending = cache.fetchQuery(options).catch(() => undefined);
  await turn();
  await api.client.auth.signOut();
  cache.setQueryData(options.queryKey, null);
  late.resolve("ok");
  await pending;
  expect(cache.getQueryData(options.queryKey)).toBeNull();
});
