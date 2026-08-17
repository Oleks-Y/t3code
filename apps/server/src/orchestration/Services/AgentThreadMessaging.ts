import type {
  AgentThreadMessagingError,
  ThreadCreateInput,
  ThreadCreateResult,
  ThreadId,
  ThreadListInput,
  ThreadListResult,
  ThreadReadInput,
  ThreadReadResult,
  ThreadSendInput,
  ThreadSendResult,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";

export interface AgentThreadMessagingShape {
  readonly list: (
    sourceThreadId: ThreadId,
    input: ThreadListInput,
  ) => Effect.Effect<ThreadListResult, AgentThreadMessagingError>;
  readonly send: (
    sourceThreadId: ThreadId,
    input: ThreadSendInput,
  ) => Effect.Effect<ThreadSendResult, AgentThreadMessagingError>;
  readonly read: (
    sourceThreadId: ThreadId,
    input: ThreadReadInput,
  ) => Effect.Effect<ThreadReadResult, AgentThreadMessagingError>;
  readonly create: (
    sourceThreadId: ThreadId,
    input: ThreadCreateInput,
  ) => Effect.Effect<ThreadCreateResult, AgentThreadMessagingError>;
}

export class AgentThreadMessaging extends Context.Service<
  AgentThreadMessaging,
  AgentThreadMessagingShape
>()("t3/orchestration/Services/AgentThreadMessaging") {}
