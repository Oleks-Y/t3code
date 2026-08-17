import * as Schema from "effect/Schema";

import {
  MessageId,
  IsoDateTime,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { McpCapabilityUnavailableError } from "./mcp.ts";
import {
  ChatAttachment,
  OrchestrationLatestTurnState,
  OrchestrationMessageRole,
  OrchestrationSessionStatus,
  ThreadCompletionNotice,
  ThreadMessageOrigin,
} from "./orchestration.ts";

export const THREAD_MESSAGE_MAX_CHARS = 32 * 1024;
export const THREAD_LIST_DEFAULT_LIMIT = 25;
export const THREAD_LIST_MAX_LIMIT = 50;
export const THREAD_READ_DEFAULT_TURN_LIMIT = 3;
export const THREAD_READ_MAX_TURN_LIMIT = 10;
export const THREAD_READ_MAX_TEXT_CHARS = 64 * 1024;

export const ThreadListInput = Schema.Struct({
  projectId: Schema.optional(ProjectId),
  limit: Schema.optional(PositiveInt.check(Schema.isLessThanOrEqualTo(THREAD_LIST_MAX_LIMIT))),
});
export type ThreadListInput = typeof ThreadListInput.Type;

export const ThreadListProject = Schema.Struct({
  id: ProjectId,
  title: TrimmedNonEmptyString,
});
export type ThreadListProject = typeof ThreadListProject.Type;

export const ThreadListTarget = Schema.Struct({
  id: ThreadId,
  title: TrimmedNonEmptyString,
  projectId: ProjectId,
  projectTitle: TrimmedNonEmptyString,
  sessionStatus: Schema.NullOr(OrchestrationSessionStatus),
  current: Schema.Boolean,
});
export type ThreadListTarget = typeof ThreadListTarget.Type;

export const ThreadListResult = Schema.Struct({
  projects: Schema.Array(ThreadListProject),
  threads: Schema.Array(ThreadListTarget),
});
export type ThreadListResult = typeof ThreadListResult.Type;

export const ThreadReadInput = Schema.Struct({
  threadId: ThreadId,
  turnLimit: Schema.optional(
    PositiveInt.check(Schema.isLessThanOrEqualTo(THREAD_READ_MAX_TURN_LIMIT)),
  ),
  beforeCursor: Schema.optional(TrimmedNonEmptyString),
});
export type ThreadReadInput = typeof ThreadReadInput.Type;

export const ThreadReadMessage = Schema.Struct({
  id: MessageId,
  role: OrchestrationMessageRole,
  text: Schema.String,
  attachments: Schema.optional(Schema.Array(ChatAttachment)),
  origin: Schema.optional(ThreadMessageOrigin),
  threadCompletion: Schema.optional(ThreadCompletionNotice),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type ThreadReadMessage = typeof ThreadReadMessage.Type;

export const ThreadReadResult = Schema.Struct({
  thread: Schema.Struct({
    id: ThreadId,
    title: TrimmedNonEmptyString,
    projectId: ProjectId,
    projectTitle: TrimmedNonEmptyString,
    archived: Schema.Boolean,
    sessionStatus: Schema.NullOr(OrchestrationSessionStatus),
    latestTurnState: Schema.NullOr(OrchestrationLatestTurnState),
  }),
  messages: Schema.Array(ThreadReadMessage),
  page: Schema.Struct({
    beforeCursor: Schema.NullOr(TrimmedNonEmptyString),
    hasMore: Schema.Boolean,
  }),
  truncated: Schema.Boolean,
});
export type ThreadReadResult = typeof ThreadReadResult.Type;

const ThreadMessageText = Schema.String.check(Schema.isMaxLength(THREAD_MESSAGE_MAX_CHARS));

export const ThreadSendInput = Schema.Struct({
  threadId: ThreadId,
  text: ThreadMessageText,
});
export type ThreadSendInput = typeof ThreadSendInput.Type;

export const ThreadSendResult = Schema.Struct({
  status: Schema.Literal("accepted"),
  threadId: ThreadId,
  messageId: MessageId,
  sequence: NonNegativeInt,
});
export type ThreadSendResult = typeof ThreadSendResult.Type;

export const ThreadCreateInput = Schema.Struct({
  projectId: Schema.optional(ProjectId),
  task: ThreadMessageText,
  title: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(200))),
});
export type ThreadCreateInput = typeof ThreadCreateInput.Type;

export const ThreadCreateResult = Schema.Struct({
  status: Schema.Literal("accepted"),
  projectId: ProjectId,
  threadId: ThreadId,
  messageId: MessageId,
  sequence: NonNegativeInt,
});
export type ThreadCreateResult = typeof ThreadCreateResult.Type;

export class AgentThreadMessagingError extends Schema.TaggedErrorClass<AgentThreadMessagingError>()(
  "AgentThreadMessagingError",
  {
    reason: Schema.Literals([
      "source-not-found",
      "target-not-found",
      "self-send",
      "thread-inactive",
      "project-not-found",
      "empty-text",
      "text-too-long",
      "internal",
    ]),
    detail: TrimmedNonEmptyString,
  },
) {
  override get message(): string {
    return this.detail;
  }
}

export const ThreadMessagingToolError = Schema.Union([
  McpCapabilityUnavailableError,
  AgentThreadMessagingError,
]);
