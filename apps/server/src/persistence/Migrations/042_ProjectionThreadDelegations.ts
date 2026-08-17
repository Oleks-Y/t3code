import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const messageColumns = yield* sql<{ readonly name: string }>`
    PRAGMA table_info(projection_thread_messages)
  `;
  if (!messageColumns.some((column) => column.name === "thread_completion_json")) {
    yield* sql`
      ALTER TABLE projection_thread_messages
      ADD COLUMN thread_completion_json TEXT
    `;
  }

  const threadColumns = yield* sql<{ readonly name: string }>`
    PRAGMA table_info(projection_threads)
  `;
  if (!threadColumns.some((column) => column.name === "latest_thread_completion_at")) {
    yield* sql`
      ALTER TABLE projection_threads
      ADD COLUMN latest_thread_completion_at TEXT
    `;
  }

  yield* sql`
    CREATE TABLE IF NOT EXISTS projection_thread_delegations (
      delegation_id TEXT PRIMARY KEY NOT NULL,
      source_thread_id TEXT NOT NULL,
      target_thread_id TEXT NOT NULL,
      target_message_id TEXT NOT NULL,
      target_turn_id TEXT,
      state TEXT NOT NULL CHECK (
        state IN ('pending', 'running', 'completed', 'failed', 'interrupted', 'discarded')
      ),
      requested_at TEXT NOT NULL,
      completed_at TEXT,
      notified_at TEXT
    )
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS projection_thread_delegations_target_state_idx
    ON projection_thread_delegations(target_thread_id, state)
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS projection_thread_delegations_unnotified_idx
    ON projection_thread_delegations(state, notified_at)
    WHERE notified_at IS NULL
  `;

  // Delegations need an acceptance-time lifecycle boundary. Historical
  // origin messages predate this projector and cannot be correlated safely,
  // so begin at the current event-store head instead of backfilling them.
  yield* sql`
    INSERT OR IGNORE INTO projection_state (
      projector, last_applied_sequence, updated_at
    ) VALUES (
      'projection.thread-delegations',
      COALESCE((SELECT MAX(sequence) FROM orchestration_events), 0),
      strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    )
  `;
});
