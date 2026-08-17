import { MessageId, ThreadId, TurnId } from "@t3tools/contracts";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { ProjectionThreadDelegationRepository } from "../Services/ProjectionThreadDelegations.ts";
import { ProjectionThreadDelegationRepositoryLive } from "./ProjectionThreadDelegations.ts";
import { SqlitePersistenceMemory } from "./Sqlite.ts";

const layer = it.layer(
  ProjectionThreadDelegationRepositoryLive.pipe(Layer.provideMerge(SqlitePersistenceMemory)),
);

layer("ProjectionThreadDelegationRepository", (it) => {
  it.effect("moves one delegation through running, terminal, and notified states", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadDelegationRepository;
      const delegationId = MessageId.make("delegation-1");
      const sourceThreadId = ThreadId.make("source-thread");
      const targetThreadId = ThreadId.make("target-thread");

      yield* repository.upsert({
        delegationId,
        sourceThreadId,
        targetThreadId,
        targetMessageId: delegationId,
        targetTurnId: null,
        state: "pending",
        requestedAt: "2026-08-12T10:00:00.000Z",
        completedAt: null,
        notifiedAt: null,
      });
      yield* repository.markRunningByTarget({
        targetThreadId,
        targetTurnId: TurnId.make("turn-1"),
        observedAt: "2026-08-12T10:00:01.000Z",
      });
      yield* repository.settleByTarget({
        targetThreadId,
        outcome: "completed",
        completedAt: "2026-08-12T10:00:02.000Z",
      });

      const terminal = yield* repository.listTerminalUnnotified(targetThreadId);
      assert.deepEqual(terminal, [
        {
          delegationId,
          sourceThreadId,
          targetThreadId,
          targetMessageId: delegationId,
          targetTurnId: TurnId.make("turn-1"),
          state: "completed",
          requestedAt: "2026-08-12T10:00:00.000Z",
          completedAt: "2026-08-12T10:00:02.000Z",
          notifiedAt: null,
        },
      ]);

      yield* repository.markNotified({
        delegationId,
        notifiedAt: "2026-08-12T10:00:03.000Z",
      });
      assert.deepEqual(yield* repository.listTerminalUnnotified(targetThreadId), []);
    }),
  );

  it.effect("does not settle a delegation from an older target lifecycle event", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadDelegationRepository;
      const delegationId = MessageId.make("delegation-newer-than-terminal");
      const targetThreadId = ThreadId.make("target-thread-stale-event");

      yield* repository.upsert({
        delegationId,
        sourceThreadId: ThreadId.make("source-thread-stale-event"),
        targetThreadId,
        targetMessageId: delegationId,
        targetTurnId: null,
        state: "pending",
        requestedAt: "2026-08-12T10:00:02.000Z",
        completedAt: null,
        notifiedAt: null,
      });
      yield* repository.settleByTarget({
        targetThreadId,
        outcome: "completed",
        completedAt: "2026-08-12T10:00:01.000Z",
      });

      assert.deepEqual(yield* repository.listTerminalUnnotified(targetThreadId), []);
    }),
  );
});
