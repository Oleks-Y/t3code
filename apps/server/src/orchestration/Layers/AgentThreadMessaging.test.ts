import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  ProjectId,
  ThreadId,
  THREAD_MESSAGE_MAX_CHARS,
  type OrchestrationCommand,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { SqlitePersistenceMemory } from "../../persistence/Layers/Sqlite.ts";
import { AgentThreadMessaging } from "../Services/AgentThreadMessaging.ts";
import { OrchestrationEngineService } from "../Services/OrchestrationEngine.ts";
import { OrchestrationCommandInvariantError } from "../Errors.ts";
import { AgentThreadMessagingLive } from "./AgentThreadMessaging.ts";
import { ProjectionSnapshotQuery } from "../Services/ProjectionSnapshotQuery.ts";

const commands: OrchestrationCommand[] = [];
let rejectCreatedThreadStart = false;
const engine = OrchestrationEngineService.of({
  readEvents: () => Stream.empty,
  dispatch: (command) => {
    commands.push(command);
    if (rejectCreatedThreadStart && command.type === "thread.turn.start") {
      return Effect.fail(
        new OrchestrationCommandInvariantError({
          commandType: command.type,
          detail: "Rejected for cleanup test.",
        }),
      );
    }
    return Effect.succeed({ sequence: commands.length });
  },
  streamDomainEvents: Stream.empty,
  latestSequence: Effect.succeed(0),
});

const layer = it.layer(
  AgentThreadMessagingLive.pipe(
    Layer.provide(Layer.succeed(OrchestrationEngineService, engine)),
    Layer.provide(
      Layer.succeed(
        ProjectionSnapshotQuery,
        ProjectionSnapshotQuery.of({
          getThreadTranscriptPage: () => Effect.succeedNone,
        } as never),
      ),
    ),
    Layer.provideMerge(SqlitePersistenceMemory),
    Layer.provideMerge(NodeServices.layer),
  ),
);

const NOW = "2026-01-01T00:00:00.000Z";
const SOURCE_THREAD_ID = ThreadId.make("thread-source");
const TARGET_THREAD_ID = ThreadId.make("thread-target");
const ARCHIVED_THREAD_ID = ThreadId.make("thread-archived");
const SOURCE_PROJECT_ID = ProjectId.make("project-source");
const TARGET_PROJECT_ID = ProjectId.make("project-target");

layer("AgentThreadMessaging", (it) => {
  it.effect("lists, sends, and creates through trusted projection data", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const messaging = yield* AgentThreadMessaging;
      commands.length = 0;

      yield* sql`
        INSERT INTO projection_projects (
          project_id, title, workspace_root, default_model_selection_json,
          scripts_json, created_at, updated_at, deleted_at
        ) VALUES
          (${SOURCE_PROJECT_ID}, 'Source project', '/tmp/source', NULL, '[]', ${NOW}, ${NOW}, NULL),
          (${TARGET_PROJECT_ID}, 'Target project', '/tmp/target', '{"instanceId":"claude","model":"claude-sonnet"}', '[]', ${NOW}, ${NOW}, NULL)
      `;
      const sourceModel = '{"instanceId":"codex","model":"gpt-5.4"}';
      yield* sql`
        INSERT INTO projection_threads (
          thread_id, project_id, title, model_selection_json, runtime_mode,
          interaction_mode, branch, worktree_path, created_at, updated_at,
          archived_at, deleted_at
        ) VALUES
          (${SOURCE_THREAD_ID}, ${SOURCE_PROJECT_ID}, 'Source thread', ${sourceModel}, 'approval-required', 'plan', NULL, NULL, ${NOW}, ${NOW}, NULL, NULL),
          (${TARGET_THREAD_ID}, ${TARGET_PROJECT_ID}, 'Target thread', ${sourceModel}, 'auto', 'default', NULL, NULL, ${NOW}, ${NOW}, NULL, NULL),
          (${ARCHIVED_THREAD_ID}, ${TARGET_PROJECT_ID}, 'Archived thread', ${sourceModel}, 'auto', 'default', NULL, NULL, ${NOW}, ${NOW}, ${NOW}, NULL)
      `;
      yield* sql`
        INSERT INTO projection_thread_sessions (
          thread_id, status, provider_name, active_turn_id, last_error, updated_at
        ) VALUES (${TARGET_THREAD_ID}, 'ready', 'codex', NULL, NULL, ${NOW})
      `;

      const listed = yield* messaging.list(SOURCE_THREAD_ID, {});
      expect(listed.projects).toEqual([
        { id: SOURCE_PROJECT_ID, title: "Source project" },
        { id: TARGET_PROJECT_ID, title: "Target project" },
      ]);
      expect(listed.threads.map((thread) => thread.id)).toEqual([
        SOURCE_THREAD_ID,
        TARGET_THREAD_ID,
      ]);
      expect(listed.threads.find((thread) => thread.id === SOURCE_THREAD_ID)?.current).toBe(true);
      expect(listed.threads.find((thread) => thread.id === TARGET_THREAD_ID)?.sessionStatus).toBe(
        "ready",
      );

      const sent = yield* messaging.send(SOURCE_THREAD_ID, {
        threadId: TARGET_THREAD_ID,
        text: "Verify the callback signature.",
      });
      expect(sent.status).toBe("accepted");
      expect(commands[0]).toMatchObject({
        type: "thread.turn.start",
        threadId: TARGET_THREAD_ID,
        sourceThreadId: SOURCE_THREAD_ID,
        runtimeMode: "auto",
        interactionMode: "default",
        message: { text: "Verify the callback signature.", attachments: [] },
      });

      const created = yield* messaging.create(SOURCE_THREAD_ID, {
        projectId: TARGET_PROJECT_ID,
        task: "Investigate the payment callback and report back.",
      });
      expect(created.status).toBe("accepted");
      expect(commands[1]).toMatchObject({
        type: "thread.create",
        projectId: TARGET_PROJECT_ID,
        title: "Investigate the payment callback and report back.",
        modelSelection: { instanceId: "claude", model: "claude-sonnet" },
        runtimeMode: "approval-required",
        interactionMode: "plan",
        worktreePath: null,
      });
      expect(commands[2]).toMatchObject({
        type: "thread.turn.start",
        threadId: created.threadId,
        sourceThreadId: SOURCE_THREAD_ID,
        titleSeed: "Investigate the payment callback and report back.",
      });

      const selfSend = yield* messaging
        .send(SOURCE_THREAD_ID, { threadId: SOURCE_THREAD_ID, text: "No" })
        .pipe(Effect.flip);
      expect(selfSend.reason).toBe("self-send");

      const archivedSend = yield* messaging
        .send(SOURCE_THREAD_ID, { threadId: ARCHIVED_THREAD_ID, text: "No" })
        .pipe(Effect.flip);
      expect(archivedSend.reason).toBe("thread-inactive");

      const oversizedSend = yield* messaging
        .send(SOURCE_THREAD_ID, {
          threadId: TARGET_THREAD_ID,
          text: "x".repeat(THREAD_MESSAGE_MAX_CHARS + 1),
        })
        .pipe(Effect.flip);
      expect(oversizedSend.reason).toBe("text-too-long");
      expect(commands).toHaveLength(3);

      commands.length = 0;
      rejectCreatedThreadStart = true;
      const createError = yield* messaging
        .create(SOURCE_THREAD_ID, { task: "This first turn will fail." })
        .pipe(Effect.flip, Effect.ensuring(Effect.sync(() => (rejectCreatedThreadStart = false))));
      expect(createError.reason).toBe("internal");
      expect(commands.map((command) => command.type)).toEqual([
        "thread.create",
        "thread.turn.start",
        "thread.delete",
      ]);
    }),
  );
});
