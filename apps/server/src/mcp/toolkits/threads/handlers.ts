import * as Effect from "effect/Effect";

import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { AgentThreadMessaging } from "../../../orchestration/Services/AgentThreadMessaging.ts";
import { ThreadToolkit } from "./tools.ts";

const handlers = {
  thread_list: (input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.requireMcpCapability("threads");
      const messaging = yield* AgentThreadMessaging;
      return yield* messaging.list(scope.threadId, input ?? {});
    }),
  thread_send: (input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.requireMcpCapability("threads");
      const messaging = yield* AgentThreadMessaging;
      return yield* messaging.send(scope.threadId, input);
    }),
  thread_read: (input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.requireMcpCapability("threads");
      const messaging = yield* AgentThreadMessaging;
      return yield* messaging.read(scope.threadId, input);
    }),
  thread_create: (input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.requireMcpCapability("threads");
      const messaging = yield* AgentThreadMessaging;
      return yield* messaging.create(scope.threadId, input);
    }),
} satisfies Parameters<typeof ThreadToolkit.toLayer>[0];

export const ThreadToolkitHandlersLive = ThreadToolkit.toLayer(handlers);
