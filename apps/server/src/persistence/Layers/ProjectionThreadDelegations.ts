import { IsoDateTime, MessageId, ThreadId, TurnId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/unstable/sql/SqlClient";
import * as SqlSchema from "effect/unstable/sql/SqlSchema";

import { toPersistenceSqlError } from "../Errors.ts";
import {
  ProjectionThreadDelegation,
  ProjectionThreadDelegationRepository,
  type ProjectionThreadDelegationRepositoryShape,
} from "../Services/ProjectionThreadDelegations.ts";

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const upsertRow = SqlSchema.void({
    Request: ProjectionThreadDelegation,
    execute: (row) => sql`
      INSERT INTO projection_thread_delegations (
        delegation_id, source_thread_id, target_thread_id, target_message_id,
        target_turn_id, state, requested_at, completed_at, notified_at
      ) VALUES (
        ${row.delegationId}, ${row.sourceThreadId}, ${row.targetThreadId},
        ${row.targetMessageId}, ${row.targetTurnId}, ${row.state}, ${row.requestedAt},
        ${row.completedAt}, ${row.notifiedAt}
      )
      ON CONFLICT (delegation_id) DO UPDATE SET
        source_thread_id = excluded.source_thread_id,
        target_thread_id = excluded.target_thread_id,
        target_message_id = excluded.target_message_id,
        target_turn_id = excluded.target_turn_id,
        state = excluded.state,
        requested_at = excluded.requested_at,
        completed_at = excluded.completed_at,
        notified_at = excluded.notified_at
    `,
  });

  const markRunningRows = SqlSchema.void({
    Request: Schema.Struct({
      targetThreadId: ThreadId,
      targetTurnId: Schema.NullOr(TurnId),
      observedAt: IsoDateTime,
    }),
    execute: ({ targetThreadId, targetTurnId, observedAt }) => sql`
      UPDATE projection_thread_delegations
      SET state = 'running', target_turn_id = COALESCE(${targetTurnId}, target_turn_id)
      WHERE target_thread_id = ${targetThreadId}
        AND state = 'pending'
        AND requested_at <= ${observedAt}
    `,
  });

  const listTerminalRows = SqlSchema.findAll({
    Request: Schema.Struct({ targetThreadId: Schema.NullOr(ThreadId) }),
    Result: ProjectionThreadDelegation,
    execute: ({ targetThreadId }) => sql`
      SELECT
        delegation_id AS "delegationId",
        source_thread_id AS "sourceThreadId",
        target_thread_id AS "targetThreadId",
        target_message_id AS "targetMessageId",
        target_turn_id AS "targetTurnId",
        state,
        requested_at AS "requestedAt",
        completed_at AS "completedAt",
        notified_at AS "notifiedAt"
      FROM projection_thread_delegations
      WHERE notified_at IS NULL
        AND state IN ('completed', 'failed', 'interrupted')
        AND (${targetThreadId} IS NULL OR target_thread_id = ${targetThreadId})
      ORDER BY completed_at ASC, delegation_id ASC
    `,
  });

  const markNotifiedRow = SqlSchema.void({
    Request: Schema.Struct({ delegationId: MessageId, notifiedAt: IsoDateTime }),
    execute: ({ delegationId, notifiedAt }) => sql`
      UPDATE projection_thread_delegations
      SET notified_at = COALESCE(notified_at, ${notifiedAt})
      WHERE delegation_id = ${delegationId}
    `,
  });

  const discardRows = SqlSchema.void({
    Request: Schema.Struct({ threadId: ThreadId, discardedAt: IsoDateTime }),
    execute: ({ threadId, discardedAt }) => sql`
      UPDATE projection_thread_delegations
      SET state = 'discarded', completed_at = COALESCE(completed_at, ${discardedAt})
      WHERE (source_thread_id = ${threadId} OR target_thread_id = ${threadId})
        AND notified_at IS NULL
        AND state IN ('pending', 'running', 'completed', 'failed', 'interrupted')
    `,
  });

  const upsert: ProjectionThreadDelegationRepositoryShape["upsert"] = (row) =>
    upsertRow(row).pipe(
      Effect.mapError(toPersistenceSqlError("ProjectionThreadDelegationRepository.upsert:query")),
    );
  const markRunningByTarget: ProjectionThreadDelegationRepositoryShape["markRunningByTarget"] = ({
    targetThreadId,
    targetTurnId,
    observedAt,
  }) =>
    markRunningRows({ targetThreadId, targetTurnId, observedAt }).pipe(
      Effect.mapError(
        toPersistenceSqlError("ProjectionThreadDelegationRepository.markRunningByTarget:query"),
      ),
    );
  const settleByTarget: ProjectionThreadDelegationRepositoryShape["settleByTarget"] = (input) =>
    sql`
      UPDATE projection_thread_delegations
      SET state = ${input.outcome}, completed_at = ${input.completedAt}
      WHERE target_thread_id = ${input.targetThreadId}
        AND state IN ('pending', 'running')
        AND requested_at <= ${input.completedAt}
    `.pipe(
      Effect.asVoid,
      Effect.mapError(
        toPersistenceSqlError("ProjectionThreadDelegationRepository.settleByTarget:query"),
      ),
    );
  const listTerminalUnnotified: ProjectionThreadDelegationRepositoryShape["listTerminalUnnotified"] =
    (targetThreadId) =>
      listTerminalRows({ targetThreadId: targetThreadId ?? null }).pipe(
        Effect.mapError(
          toPersistenceSqlError(
            "ProjectionThreadDelegationRepository.listTerminalUnnotified:query",
          ),
        ),
      );
  const markNotified: ProjectionThreadDelegationRepositoryShape["markNotified"] = (input) =>
    markNotifiedRow({ delegationId: input.delegationId, notifiedAt: input.notifiedAt }).pipe(
      Effect.mapError(
        toPersistenceSqlError("ProjectionThreadDelegationRepository.markNotified:query"),
      ),
    );
  const discardByThread: ProjectionThreadDelegationRepositoryShape["discardByThread"] = (input) =>
    discardRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlError("ProjectionThreadDelegationRepository.discardByThread:query"),
      ),
    );

  return {
    upsert,
    markRunningByTarget,
    settleByTarget,
    listTerminalUnnotified,
    markNotified,
    discardByThread,
  } satisfies ProjectionThreadDelegationRepositoryShape;
});

export const ProjectionThreadDelegationRepositoryLive = Layer.effect(
  ProjectionThreadDelegationRepository,
  make,
);
