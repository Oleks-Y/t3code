import {
  AgentThreadMessagingError,
  CommandId,
  MessageId,
  ModelSelection,
  OrchestrationSessionStatus,
  ProjectId,
  ProviderInteractionMode,
  RuntimeMode,
  ThreadId,
  THREAD_LIST_DEFAULT_LIMIT,
  THREAD_MESSAGE_MAX_CHARS,
  THREAD_READ_DEFAULT_TURN_LIMIT,
  type ThreadCreateInput,
  type ThreadCreateResult,
  type ThreadListInput,
  type ThreadListResult,
  type ThreadReadInput,
  type ThreadReadResult,
  type ThreadSendInput,
  type ThreadSendResult,
} from "@t3tools/contracts";
import * as Crypto from "effect/Crypto";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/unstable/sql/SqlClient";
import * as SqlSchema from "effect/unstable/sql/SqlSchema";

import { OrchestrationEngineService } from "../Services/OrchestrationEngine.ts";
import {
  AgentThreadMessaging,
  type AgentThreadMessagingShape,
} from "../Services/AgentThreadMessaging.ts";
import { ProjectionSnapshotQuery } from "../Services/ProjectionSnapshotQuery.ts";

const ListTargetsQuery = Schema.Struct({
  projectId: Schema.NullOr(ProjectId),
  limit: Schema.Int,
});

const ProjectListRow = Schema.Struct({
  projectId: ProjectId,
  title: Schema.String,
});

const ThreadListRow = Schema.Struct({
  threadId: ThreadId,
  title: Schema.String,
  projectId: ProjectId,
  projectTitle: Schema.String,
  sessionStatus: Schema.NullOr(OrchestrationSessionStatus),
});

const ThreadLookup = Schema.Struct({ threadId: ThreadId });
const ProjectLookup = Schema.Struct({ projectId: ProjectId });

const ThreadContextRow = Schema.Struct({
  threadId: ThreadId,
  projectId: ProjectId,
  threadTitle: Schema.String,
  projectTitle: Schema.String,
  modelSelection: Schema.fromJsonString(ModelSelection),
  runtimeMode: RuntimeMode,
  interactionMode: ProviderInteractionMode,
  archivedAt: Schema.NullOr(Schema.String),
  deletedAt: Schema.NullOr(Schema.String),
  projectDeletedAt: Schema.NullOr(Schema.String),
});

const ProjectContextRow = Schema.Struct({
  projectId: ProjectId,
  title: Schema.String,
  defaultModelSelection: Schema.NullOr(Schema.fromJsonString(ModelSelection)),
  deletedAt: Schema.NullOr(Schema.String),
});

type ThreadContext = typeof ThreadContextRow.Type;

const messagingError = (
  reason: AgentThreadMessagingError["reason"],
  detail: string,
): AgentThreadMessagingError => new AgentThreadMessagingError({ reason, detail });

const internalError = (operation: string): AgentThreadMessagingError =>
  messagingError("internal", `Thread messaging failed during ${operation}.`);

function deriveThreadTitle(task: string): string {
  const title = task.replace(/\s+/g, " ").trim().slice(0, 72);
  return title.length > 0 ? title : "New thread";
}

const makeAgentThreadMessaging = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const crypto = yield* Crypto.Crypto;
  const orchestrationEngine = yield* OrchestrationEngineService;
  const projectionSnapshotQuery = yield* ProjectionSnapshotQuery;

  const listProjectRows = SqlSchema.findAll({
    Request: ListTargetsQuery,
    Result: ProjectListRow,
    execute: ({ projectId }) => sql`
      SELECT
        project_id AS "projectId",
        title
      FROM projection_projects
      WHERE deleted_at IS NULL
        AND (${projectId} IS NULL OR project_id = ${projectId})
      ORDER BY created_at ASC, project_id ASC
    `,
  });

  const listThreadRows = SqlSchema.findAll({
    Request: ListTargetsQuery,
    Result: ThreadListRow,
    execute: ({ projectId, limit }) => sql`
      SELECT
        thread.thread_id AS "threadId",
        thread.title,
        thread.project_id AS "projectId",
        project.title AS "projectTitle",
        session.status AS "sessionStatus"
      FROM projection_threads AS thread
      INNER JOIN projection_projects AS project
        ON project.project_id = thread.project_id
      LEFT JOIN projection_thread_sessions AS session
        ON session.thread_id = thread.thread_id
      WHERE thread.deleted_at IS NULL
        AND thread.archived_at IS NULL
        AND project.deleted_at IS NULL
        AND (${projectId} IS NULL OR thread.project_id = ${projectId})
      ORDER BY thread.updated_at DESC, thread.thread_id ASC
      LIMIT ${limit}
    `,
  });

  const getThreadContextRow = SqlSchema.findOneOption({
    Request: ThreadLookup,
    Result: ThreadContextRow,
    execute: ({ threadId }) => sql`
      SELECT
        thread.thread_id AS "threadId",
        thread.project_id AS "projectId",
        thread.title AS "threadTitle",
        project.title AS "projectTitle",
        thread.model_selection_json AS "modelSelection",
        thread.runtime_mode AS "runtimeMode",
        thread.interaction_mode AS "interactionMode",
        thread.archived_at AS "archivedAt",
        thread.deleted_at AS "deletedAt",
        project.deleted_at AS "projectDeletedAt"
      FROM projection_threads AS thread
      INNER JOIN projection_projects AS project
        ON project.project_id = thread.project_id
      WHERE thread.thread_id = ${threadId}
      LIMIT 1
    `,
  });

  const getProjectContextRow = SqlSchema.findOneOption({
    Request: ProjectLookup,
    Result: ProjectContextRow,
    execute: ({ projectId }) => sql`
      SELECT
        project_id AS "projectId",
        title,
        default_model_selection_json AS "defaultModelSelection",
        deleted_at AS "deletedAt"
      FROM projection_projects
      WHERE project_id = ${projectId}
      LIMIT 1
    `,
  });

  const queryThread = (threadId: ThreadId, operation: string) =>
    getThreadContextRow({ threadId }).pipe(Effect.mapError(() => internalError(operation)));
  const queryProject = (projectId: ProjectId, operation: string) =>
    getProjectContextRow({ projectId }).pipe(Effect.mapError(() => internalError(operation)));

  const requireSourceThread = Effect.fn("AgentThreadMessaging.requireSourceThread")(function* (
    sourceThreadId: ThreadId,
  ): Effect.fn.Return<ThreadContext, AgentThreadMessagingError> {
    const source = yield* queryThread(sourceThreadId, "source lookup");
    if (Option.isNone(source)) {
      return yield* messagingError(
        "source-not-found",
        `Source thread '${sourceThreadId}' does not exist.`,
      );
    }
    if (
      source.value.archivedAt !== null ||
      source.value.deletedAt !== null ||
      source.value.projectDeletedAt !== null
    ) {
      return yield* messagingError(
        "thread-inactive",
        `Source thread '${sourceThreadId}' is not active.`,
      );
    }
    return source.value;
  });

  const requireMessageText = Effect.fn("AgentThreadMessaging.requireMessageText")(function* (
    text: string,
  ) {
    if (text.trim().length === 0) {
      return yield* messagingError("empty-text", "Thread messages must contain text.");
    }
    if (text.length > THREAD_MESSAGE_MAX_CHARS) {
      return yield* messagingError(
        "text-too-long",
        `Thread messages cannot exceed ${THREAD_MESSAGE_MAX_CHARS} characters.`,
      );
    }
    return text;
  });

  const nextUuid = (operation: string) =>
    crypto.randomUUIDv4.pipe(Effect.mapError(() => internalError(operation)));
  const nextCommandId = (tag: string) =>
    nextUuid("identifier generation").pipe(
      Effect.map((uuid) => CommandId.make(`provider:${tag}:${uuid}`)),
    );
  const nowIso = Effect.map(DateTime.now, DateTime.formatIso);
  const dispatch = (
    command: Parameters<typeof orchestrationEngine.dispatch>[0],
    operation: string,
  ) =>
    orchestrationEngine
      .dispatch(command)
      .pipe(
        Effect.mapError((error) =>
          messagingError(
            "internal",
            `Thread messaging ${operation} was rejected: ${error.message}`,
          ),
        ),
      );

  const list: AgentThreadMessagingShape["list"] = Effect.fn("AgentThreadMessaging.list")(function* (
    sourceThreadId: ThreadId,
    input: ThreadListInput,
  ): Effect.fn.Return<ThreadListResult, AgentThreadMessagingError> {
    yield* requireSourceThread(sourceThreadId);
    const query = {
      projectId: input.projectId ?? null,
      limit: input.limit ?? THREAD_LIST_DEFAULT_LIMIT,
    };
    const [projects, threads] = yield* Effect.all([
      listProjectRows(query),
      listThreadRows(query),
    ]).pipe(Effect.mapError(() => internalError("target listing")));
    return {
      projects: projects.map((project) => ({ id: project.projectId, title: project.title })),
      threads: threads.map((thread) => ({
        id: thread.threadId,
        title: thread.title,
        projectId: thread.projectId,
        projectTitle: thread.projectTitle,
        sessionStatus: thread.sessionStatus,
        current: thread.threadId === sourceThreadId,
      })),
    };
  });

  const send: AgentThreadMessagingShape["send"] = Effect.fn("AgentThreadMessaging.send")(function* (
    sourceThreadId: ThreadId,
    input: ThreadSendInput,
  ): Effect.fn.Return<ThreadSendResult, AgentThreadMessagingError> {
    yield* requireSourceThread(sourceThreadId);
    const text = yield* requireMessageText(input.text);
    if (input.threadId === sourceThreadId) {
      return yield* messagingError(
        "self-send",
        `Thread '${sourceThreadId}' cannot send a message to itself.`,
      );
    }
    const target = yield* queryThread(input.threadId, "target lookup");
    if (Option.isNone(target)) {
      return yield* messagingError(
        "target-not-found",
        `Target thread '${input.threadId}' does not exist.`,
      );
    }
    if (
      target.value.archivedAt !== null ||
      target.value.deletedAt !== null ||
      target.value.projectDeletedAt !== null
    ) {
      return yield* messagingError(
        "thread-inactive",
        `Target thread '${input.threadId}' is not active.`,
      );
    }

    const messageId = MessageId.make(yield* nextUuid("message identifier generation"));
    const result = yield* dispatch(
      {
        type: "thread.turn.start",
        commandId: yield* nextCommandId("thread-send"),
        threadId: input.threadId,
        message: { messageId, role: "user", text, attachments: [] },
        runtimeMode: target.value.runtimeMode,
        interactionMode: target.value.interactionMode,
        sourceThreadId,
        createdAt: yield* nowIso,
      },
      "send",
    );
    return { status: "accepted", threadId: input.threadId, messageId, sequence: result.sequence };
  });

  const read: AgentThreadMessagingShape["read"] = Effect.fn("AgentThreadMessaging.read")(function* (
    sourceThreadId: ThreadId,
    input: ThreadReadInput,
  ): Effect.fn.Return<ThreadReadResult, AgentThreadMessagingError> {
    yield* requireSourceThread(sourceThreadId);
    const result = yield* projectionSnapshotQuery
      .getThreadTranscriptPage(
        input.threadId,
        input.turnLimit ?? THREAD_READ_DEFAULT_TURN_LIMIT,
        input.beforeCursor,
      )
      .pipe(Effect.mapError(() => internalError("transcript read")));
    if (Option.isNone(result)) {
      return yield* messagingError(
        "target-not-found",
        `Target thread '${input.threadId}' does not exist.`,
      );
    }
    return result.value;
  });

  const create: AgentThreadMessagingShape["create"] = Effect.fn("AgentThreadMessaging.create")(
    function* (
      sourceThreadId: ThreadId,
      input: ThreadCreateInput,
    ): Effect.fn.Return<ThreadCreateResult, AgentThreadMessagingError> {
      const source = yield* requireSourceThread(sourceThreadId);
      const task = yield* requireMessageText(input.task);
      const projectId = input.projectId ?? source.projectId;
      const project = yield* queryProject(projectId, "project lookup");
      if (Option.isNone(project) || project.value.deletedAt !== null) {
        return yield* messagingError(
          "project-not-found",
          `Target project '${projectId}' does not exist.`,
        );
      }

      const threadId = ThreadId.make(yield* nextUuid("thread identifier generation"));
      const messageId = MessageId.make(yield* nextUuid("message identifier generation"));
      const createdAt = yield* nowIso;
      const generatedTitle = deriveThreadTitle(task);
      const title = input.title ?? generatedTitle;
      const modelSelection = project.value.defaultModelSelection ?? source.modelSelection;

      yield* dispatch(
        {
          type: "thread.create",
          commandId: yield* nextCommandId("thread-create"),
          threadId,
          projectId,
          title,
          modelSelection,
          runtimeMode: source.runtimeMode,
          interactionMode: source.interactionMode,
          branch: null,
          worktreePath: null,
          createdAt,
        },
        "create",
      );

      const cleanup = nextCommandId("thread-create-cleanup").pipe(
        Effect.flatMap((commandId) =>
          orchestrationEngine.dispatch({ type: "thread.delete", commandId, threadId }),
        ),
        Effect.ignoreCause({ log: true }),
      );
      const result = yield* dispatch(
        {
          type: "thread.turn.start",
          commandId: yield* nextCommandId("thread-create-turn"),
          threadId,
          message: { messageId, role: "user", text: task, attachments: [] },
          ...(input.title === undefined ? { titleSeed: generatedTitle } : {}),
          runtimeMode: source.runtimeMode,
          interactionMode: source.interactionMode,
          sourceThreadId,
          createdAt,
        },
        "created-thread start",
      ).pipe(Effect.catch((error) => cleanup.pipe(Effect.andThen(Effect.fail(error)))));

      return { status: "accepted", projectId, threadId, messageId, sequence: result.sequence };
    },
  );

  return AgentThreadMessaging.of({ list, read, send, create });
});

export const AgentThreadMessagingLive = Layer.effect(
  AgentThreadMessaging,
  makeAgentThreadMessaging,
);
