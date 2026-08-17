import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  CommandId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type OrchestrationReadModel,
  type OrchestrationThread,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { decideOrchestrationCommand } from "./decider.ts";

const NOW = "2026-01-01T00:00:00.000Z";
const SOURCE_THREAD_ID = ThreadId.make("thread-source");
const TARGET_THREAD_ID = ThreadId.make("thread-target");

function makeThread(input: {
  readonly id: ThreadId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly archivedAt?: string | null;
}): OrchestrationThread {
  return {
    id: input.id,
    projectId: input.projectId,
    title: input.title,
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    latestTurn: null,
    createdAt: NOW,
    updatedAt: NOW,
    archivedAt: input.archivedAt ?? null,
    settledOverride: null,
    settledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    deletedAt: null,
    messages: [],
    proposedPlans: [],
    activities: [],
    checkpoints: [],
    session: null,
  };
}

function makeReadModel(targetArchivedAt: string | null = null): OrchestrationReadModel {
  const sourceProjectId = ProjectId.make("project-source");
  const targetProjectId = ProjectId.make("project-target");
  return {
    snapshotSequence: 0,
    projects: [
      {
        id: sourceProjectId,
        title: "Source project",
        workspaceRoot: "/tmp/source",
        defaultModelSelection: null,
        scripts: [],
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      },
      {
        id: targetProjectId,
        title: "Target project",
        workspaceRoot: "/tmp/target",
        defaultModelSelection: null,
        scripts: [],
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      },
    ],
    threads: [
      makeThread({ id: SOURCE_THREAD_ID, projectId: sourceProjectId, title: "Source thread" }),
      makeThread({
        id: TARGET_THREAD_ID,
        projectId: targetProjectId,
        title: "Target thread",
        archivedAt: targetArchivedAt,
      }),
    ],
    updatedAt: NOW,
  };
}

function turnStart(sourceThreadId: ThreadId, targetThreadId = TARGET_THREAD_ID) {
  return {
    type: "thread.turn.start" as const,
    commandId: CommandId.make("provider:thread-send:command-1"),
    threadId: targetThreadId,
    message: {
      messageId: MessageId.make("message-thread-send"),
      role: "user" as const,
      text: "Check the callback signature.",
      attachments: [],
    },
    runtimeMode: "full-access" as const,
    interactionMode: "default" as const,
    sourceThreadId,
    createdAt: NOW,
  };
}

it.layer(NodeServices.layer)("thread message decider", (it) => {
  it.effect("creates origin snapshots from the trusted source thread", () =>
    Effect.gen(function* () {
      const result = yield* decideOrchestrationCommand({
        command: turnStart(SOURCE_THREAD_ID),
        readModel: makeReadModel(),
      });
      const events = Array.isArray(result) ? result : [result];
      expect(events).toHaveLength(2);
      expect(events[0]?.type).toBe("thread.message-sent");
      if (events[0]?.type === "thread.message-sent") {
        expect(events[0].payload.origin).toEqual({
          kind: "thread",
          threadId: SOURCE_THREAD_ID,
          projectId: ProjectId.make("project-source"),
          threadTitle: "Source thread",
          projectTitle: "Source project",
        });
      }
    }),
  );

  it.effect("rejects self-send before emitting a message", () =>
    Effect.gen(function* () {
      const error = yield* decideOrchestrationCommand({
        command: turnStart(SOURCE_THREAD_ID, SOURCE_THREAD_ID),
        readModel: makeReadModel(),
      }).pipe(Effect.flip);
      expect(error.message).toContain("cannot send a message to itself");
    }),
  );

  it.effect("rejects archived targets before emitting a message", () =>
    Effect.gen(function* () {
      const error = yield* decideOrchestrationCommand({
        command: turnStart(SOURCE_THREAD_ID),
        readModel: makeReadModel("2026-01-02T00:00:00.000Z"),
      }).pipe(Effect.flip);
      expect(error.message).toContain("is already archived");
    }),
  );

  it.effect("creates one structured source notice without starting a provider turn", () =>
    Effect.gen(function* () {
      const result = yield* decideOrchestrationCommand({
        command: {
          type: "thread.delegation.notify",
          commandId: CommandId.make("thread-delegation-notify:message-thread-send"),
          threadId: SOURCE_THREAD_ID,
          messageId: MessageId.make("thread-delegation-notice:message-thread-send"),
          delegationId: MessageId.make("message-thread-send"),
          targetMessageId: MessageId.make("message-thread-send"),
          targetThreadId: TARGET_THREAD_ID,
          outcome: "completed",
          completedAt: "2026-01-01T00:01:00.000Z",
          createdAt: "2026-01-01T00:01:00.000Z",
        },
        readModel: makeReadModel(),
      });
      const events = Array.isArray(result) ? result : [result];
      expect(events.map((event) => event.type)).toEqual(["thread.message-sent"]);
      const notice = events[0];
      if (notice?.type === "thread.message-sent") {
        expect(notice.payload.role).toBe("system");
        expect(notice.payload.origin?.threadId).toBe(TARGET_THREAD_ID);
        expect(notice.payload.threadCompletion).toMatchObject({
          delegationId: "message-thread-send",
          targetThreadId: TARGET_THREAD_ID,
          outcome: "completed",
        });
      }
    }),
  );
});
