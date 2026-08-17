import {
  ThreadCreateInput,
  ThreadCreateResult,
  ThreadListInput,
  ThreadListResult,
  ThreadReadInput,
  ThreadReadResult,
  ThreadMessagingToolError,
  ThreadSendInput,
  ThreadSendResult,
} from "@t3tools/contracts";
import { Tool, Toolkit } from "effect/unstable/ai";

import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { AgentThreadMessaging } from "../../../orchestration/Services/AgentThreadMessaging.ts";

const dependencies = [McpInvocationContext.McpInvocationContext, AgentThreadMessaging];

export const ThreadListTool = Tool.make("thread_list", {
  description:
    "List active projects and thread targets in this T3 Code environment. Returns compact IDs, titles, and session states. Use projectId to filter, and limit to bound the number of threads.",
  parameters: ThreadListInput,
  success: ThreadListResult,
  failure: ThreadMessagingToolError,
  dependencies,
})
  .annotate(Tool.Title, "List T3 Code threads")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

export const ThreadSendTool = Tool.make("thread_send", {
  description:
    "Send one text message to another active thread in this T3 Code environment. The target accepts a normal user turn and may start or steer its provider. This returns after acceptance and does not wait for the target agent to finish.",
  parameters: ThreadSendInput,
  success: ThreadSendResult,
  failure: ThreadMessagingToolError,
  dependencies,
})
  .annotate(Tool.Title, "Send message to T3 Code thread")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, true);

export const ThreadReadTool = Tool.make("thread_read", {
  description:
    "Read a bounded page of messages from a thread in this T3 Code environment. Use this after thread_send or thread_create reports acceptance, or after the sender receives a child completion notice. Active and archived threads are readable; deleted threads are not.",
  parameters: ThreadReadInput,
  success: ThreadReadResult,
  failure: ThreadMessagingToolError,
  dependencies,
})
  .annotate(Tool.Title, "Read T3 Code thread")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

export const ThreadCreateTool = Tool.make("thread_create", {
  description:
    "Create and start a local project-root thread in this T3 Code environment. Omit projectId to use the source thread's project. This returns after the first turn is accepted and does not wait for the new agent to finish.",
  parameters: ThreadCreateInput,
  success: ThreadCreateResult,
  failure: ThreadMessagingToolError,
  dependencies,
})
  .annotate(Tool.Title, "Create T3 Code thread")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, true);

export const ThreadToolkit = Toolkit.make(
  ThreadListTool,
  ThreadReadTool,
  ThreadSendTool,
  ThreadCreateTool,
);
