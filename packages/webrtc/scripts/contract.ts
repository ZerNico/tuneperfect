import { getEventIteratorSchemaDetails } from "@orpc/contract";

export interface RouteSchemas {
  input?: unknown;
  /** What a call answers, or for a stream each of its events. */
  output?: unknown;
}

/** Every route of a contract by its path (`remote.act`). */
export function routes(contract: object, path: string[] = []): Map<string, RouteSchemas> {
  if (!("~orpc" in contract)) {
    return new Map(Object.entries(contract).flatMap(([key, child]) => [...routes(child as object, [...path, key])]));
  }
  const { inputSchema, outputSchema } = contract["~orpc"] as {
    inputSchema?: Parameters<typeof getEventIteratorSchemaDetails>[0];
    outputSchema?: Parameters<typeof getEventIteratorSchemaDetails>[0];
  };
  const output = getEventIteratorSchemaDetails(outputSchema)?.yields ?? outputSchema;
  return new Map([[path.join("."), { input: inputSchema, output }]]);
}
