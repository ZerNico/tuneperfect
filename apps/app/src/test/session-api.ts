import { ORPCError } from "@orpc/client";

import { createSessionClient } from "../lib/session-client";

// Keep the real oRPC codec, interceptors and retry plugin. Only the HTTP boundary is scripted.
export type Reply = "ok" | "unauthorized" | "invalid" | "forbidden" | "offline" | "unavailable";
export const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

export function sessionApi(reply: (path: string, attempt: number) => Reply | Promise<Reply>) {
  const calls: string[] = [];
  let expirations = 0;
  const client = createSessionClient(
    "https://example.invalid/rpc",
    () => {
      expirations++;
    },
    async (request, init) => {
      if (init.credentials !== "include") throw new Error("Session cookies omitted");
      const path = new URL(request.url).pathname.slice("/rpc/".length);
      calls.push(path);
      const response = await reply(path, calls.filter((entry) => entry === path).length);
      if (response === "ok") return Response.json({ json: { id: "member" } });
      if (response === "offline") throw new TypeError("offline");
      const error =
        response === "invalid"
          ? new ORPCError("INVALID_CREDENTIALS", { status: 401, defined: true })
          : new ORPCError(
              response === "unauthorized"
                ? "UNAUTHORIZED"
                : response === "forbidden"
                  ? "FORBIDDEN"
                  : "SERVICE_UNAVAILABLE",
            );
      return Response.json({ json: error.toJSON() }, { status: error.status });
    },
  );
  return { client, calls, expirations: () => expirations };
}

export async function outcome(call: Promise<unknown>) {
  try {
    await call;
    return "ok";
  } catch (error) {
    if (error instanceof ORPCError) return error.code;
    if (error instanceof Error && error.name === "AbortError") return "cancelled";
    if (error instanceof TypeError && error.message === "offline") return "offline";
    throw error;
  }
}
