import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  THREAD_MESSAGE_MAX_CHARS,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { McpSchema, McpServer } from "effect/unstable/ai";

import * as McpHttpServer from "../../McpHttpServer.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { AgentThreadMessaging } from "../../../orchestration/Services/AgentThreadMessaging.ts";

const sourceThreadId = ThreadId.make("thread-source");
const targetThreadId = ThreadId.make("thread-target");
const projectId = ProjectId.make("project-source");
const calls: Array<{ readonly operation: string; readonly sourceThreadId: ThreadId }> = [];

const messaging = AgentThreadMessaging.of({
  read: (source, input) => {
    calls.push({ operation: "read", sourceThreadId: source });
    return Effect.succeed({
      thread: {
        id: input.threadId,
        title: "Target thread",
        projectId,
        projectTitle: "Source project",
        archived: false,
        sessionStatus: "ready" as const,
        latestTurnState: "completed" as const,
      },
      messages: [],
      page: { beforeCursor: null, hasMore: false },
      truncated: false,
    });
  },
  list: (source) => {
    calls.push({ operation: "list", sourceThreadId: source });
    return Effect.succeed({
      projects: [{ id: projectId, title: "Source project" }],
      threads: [
        {
          id: targetThreadId,
          title: "Target thread",
          projectId,
          projectTitle: "Source project",
          sessionStatus: "ready" as const,
          current: false,
        },
      ],
    });
  },
  send: (source, input) => {
    calls.push({ operation: "send", sourceThreadId: source });
    return Effect.succeed({
      status: "accepted" as const,
      threadId: input.threadId,
      messageId: MessageId.make("message-sent"),
      sequence: 41,
    });
  },
  create: (source, input) => {
    calls.push({ operation: "create", sourceThreadId: source });
    return Effect.succeed({
      status: "accepted" as const,
      projectId: input.projectId ?? projectId,
      threadId: ThreadId.make("thread-created"),
      messageId: MessageId.make("message-created"),
      sequence: 43,
    });
  },
});

const invocation: McpInvocationContext.McpInvocationScope = {
  environmentId: EnvironmentId.make("environment-thread-tools"),
  threadId: sourceThreadId,
  providerSessionId: "provider-session-thread-tools",
  providerInstanceId: ProviderInstanceId.make("codex"),
  capabilities: new Set(["threads"]),
  issuedAt: 1,
};

const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "thread-tool-test", version: "1.0.0" },
  },
  getClient: Effect.die("unused"),
});

const TestLayer = McpHttpServer.ThreadToolkitRegistrationLive.pipe(
  Layer.provideMerge(McpServer.McpServer.layer),
  Layer.provide(Layer.succeed(AgentThreadMessaging, messaging)),
);

it.effect("registers thread tool annotations and derives the sender from MCP scope", () =>
  Effect.gen(function* () {
    calls.length = 0;
    const server = yield* McpServer.McpServer;
    const listTool = server.tools.find(({ tool }) => tool.name === "thread_list");
    const readTool = server.tools.find(({ tool }) => tool.name === "thread_read");
    const sendTool = server.tools.find(({ tool }) => tool.name === "thread_send");
    const createTool = server.tools.find(({ tool }) => tool.name === "thread_create");

    expect(listTool?.tool.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(sendTool?.tool.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    });
    expect(readTool?.tool.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(createTool?.tool.annotations?.destructiveHint).toBe(true);

    const list = yield* server.callTool({ name: "thread_list", arguments: {} });
    const send = yield* server.callTool({
      name: "thread_send",
      arguments: { threadId: targetThreadId, text: "Check the callback." },
    });
    const read = yield* server.callTool({
      name: "thread_read",
      arguments: { threadId: targetThreadId },
    });

    expect(list.isError).toBe(false);
    expect(list.structuredContent).toMatchObject({
      threads: [{ id: targetThreadId, current: false }],
    });
    expect(send.structuredContent).toMatchObject({ status: "accepted", sequence: 41 });
    expect(read.structuredContent).toMatchObject({
      thread: { id: targetThreadId, latestTurnState: "completed" },
      messages: [],
    });
    expect(calls).toEqual([
      { operation: "list", sourceThreadId },
      { operation: "send", sourceThreadId },
      { operation: "read", sourceThreadId },
    ]);
  }).pipe(
    Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
    Effect.provideService(McpSchema.McpServerClient, client),
    Effect.provide(TestLayer),
  ),
);

it.effect("rejects messages above the thread tool limit before the handler runs", () =>
  Effect.gen(function* () {
    calls.length = 0;
    const server = yield* McpServer.McpServer;
    const error = yield* server
      .callTool({
        name: "thread_send",
        arguments: { threadId: targetThreadId, text: "x".repeat(THREAD_MESSAGE_MAX_CHARS + 1) },
      })
      .pipe(Effect.flip);

    expect(error._tag).toBe("InvalidParams");
    expect(calls).toEqual([]);
  }).pipe(
    Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
    Effect.provideService(McpSchema.McpServerClient, client),
    Effect.provide(TestLayer),
  ),
);
