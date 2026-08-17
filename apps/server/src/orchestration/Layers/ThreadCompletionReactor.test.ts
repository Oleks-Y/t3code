import { MessageId, ThreadId, type OrchestrationCommand } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { describe, expect, it } from "vite-plus/test";

import { ProjectionThreadDelegationRepository } from "../../persistence/Services/ProjectionThreadDelegations.ts";
import { OrchestrationEngineService } from "../Services/OrchestrationEngine.ts";
import { makeThreadCompletionReactor } from "./ThreadCompletionReactor.ts";

describe("ThreadCompletionReactor", () => {
  it("reconciles an unnotified terminal delegation on startup", () => {
    const dispatched: Array<OrchestrationCommand> = [];
    const delegationId = MessageId.make("delegation-recovery");
    const sourceThreadId = ThreadId.make("source-recovery");
    const targetThreadId = ThreadId.make("target-recovery");

    const layer = Layer.mergeAll(
      Layer.succeed(OrchestrationEngineService, {
        readEvents: () => Stream.empty,
        dispatch: (command) => {
          dispatched.push(command);
          return Effect.succeed({ sequence: 42 });
        },
        streamDomainEvents: Stream.never,
        latestSequence: Effect.succeed(42),
      }),
      Layer.succeed(ProjectionThreadDelegationRepository, {
        upsert: () => Effect.void,
        markRunningByTarget: () => Effect.void,
        settleByTarget: () => Effect.void,
        listTerminalUnnotified: () =>
          Effect.succeed([
            {
              delegationId,
              sourceThreadId,
              targetThreadId,
              targetMessageId: MessageId.make("target-message-recovery"),
              targetTurnId: null,
              state: "completed" as const,
              requestedAt: "2026-08-12T10:00:00.000Z",
              completedAt: "2026-08-12T10:01:00.000Z",
              notifiedAt: null,
            },
          ]),
        markNotified: () => Effect.void,
        discardByThread: () => Effect.void,
      }),
    );

    return Effect.scoped(
      Effect.gen(function* () {
        const reactor = yield* makeThreadCompletionReactor;
        yield* reactor.start();
        yield* reactor.drain;

        expect(dispatched).toHaveLength(1);
        expect(dispatched[0]).toMatchObject({
          type: "thread.delegation.notify",
          commandId: `thread-delegation-notify:${delegationId}`,
          messageId: `thread-delegation-notice:${delegationId}`,
          threadId: sourceThreadId,
          targetThreadId,
          outcome: "completed",
        });
      }),
    ).pipe(Effect.provide(layer));
  });
});
