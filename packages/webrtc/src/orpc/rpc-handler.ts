import type { AnyContractRouter } from "@orpc/contract";
import type { Context, Router } from "@orpc/server";
import type { StandardRPCHandlerOptions } from "@orpc/server/standard";
import { StandardRPCHandler } from "@orpc/server/standard";

import { DataChannelHandler } from "./handler";

export type RPCHandlerOptions<T extends Context> = StandardRPCHandlerOptions<T>;

export class RPCHandler<T extends Context> extends DataChannelHandler<T> {
  constructor(router: Router<AnyContractRouter, T>, options: NoInfer<RPCHandlerOptions<T>> = {}) {
    super(new StandardRPCHandler(router, options));
  }
}
