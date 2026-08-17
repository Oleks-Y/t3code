import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";
import * as NodeSqliteClient from "../NodeSqliteClient.ts";

const layer = it.layer(Layer.mergeAll(NodeSqliteClient.layerMemory()));

layer("042_ProjectionThreadDelegations", (it) => {
  it.effect("adds delegation lifecycle and completion projection fields without backfill", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 41 });
      yield* runMigrations({ toMigrationInclusive: 42 });

      const messageColumns = yield* sql<{ readonly name: string }>`
        PRAGMA table_info(projection_thread_messages)
      `;
      const threadColumns = yield* sql<{ readonly name: string }>`
        PRAGMA table_info(projection_threads)
      `;
      const delegationColumns = yield* sql<{ readonly name: string }>`
        PRAGMA table_info(projection_thread_delegations)
      `;
      const projector = yield* sql<{
        readonly projector: string;
        readonly lastAppliedSequence: number;
      }>`
        SELECT projector, last_applied_sequence AS "lastAppliedSequence"
        FROM projection_state
        WHERE projector = 'projection.thread-delegations'
      `;

      assert.isTrue(messageColumns.some((column) => column.name === "thread_completion_json"));
      assert.isTrue(threadColumns.some((column) => column.name === "latest_thread_completion_at"));
      assert.isTrue(delegationColumns.some((column) => column.name === "notified_at"));
      assert.deepEqual(projector, [
        { projector: "projection.thread-delegations", lastAppliedSequence: 0 },
      ]);
    }),
  );
});
