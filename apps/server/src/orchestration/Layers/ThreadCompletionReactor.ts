import { CommandId, MessageId, type OrchestrationEvent, type ThreadId } from "@t3tools/contracts";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import { ProjectionThreadDelegationRepositoryLive } from "../../persistence/Layers/ProjectionThreadDelegations.ts";
import {
  ProjectionThreadDelegationRepository,
  type ProjectionThreadDelegation,
} from "../../persistence/Services/ProjectionThreadDelegations.ts";
import { forkParked } from "../../serverActivation.ts";
import { OrchestrationEngineService } from "../Services/OrchestrationEngine.ts";
import {
  ThreadCompletionReactor,
  type ThreadCompletionReactorShape,
} from "../Services/ThreadCompletionReactor.ts";

type TerminalSessionEvent = Extract<OrchestrationEvent, { type: "thread.session-set" }>;

function isTerminalSessionEvent(event: OrchestrationEvent): event is TerminalSessionEvent {
  return (
    event.type === "thread.session-set" &&
    event.payload.session.status !== "starting" &&
    event.payload.session.status !== "running"
  );
}

export const makeThreadCompletionReactor = Effect.gen(function* () {
  const orchestrationEngine = yield* OrchestrationEngineService;
  const delegations = yield* ProjectionThreadDelegationRepository;

  const notify = Effect.fn("ThreadCompletionReactor.notify")(function* (
    delegation: ProjectionThreadDelegation,
  ) {
    if (
      delegation.completedAt === null ||
      (delegation.state !== "completed" &&
        delegation.state !== "failed" &&
        delegation.state !== "interrupted")
    ) {
      return;
    }
    const createdAt = DateTime.formatIso(yield* DateTime.now);
    yield* orchestrationEngine.dispatch({
      type: "thread.delegation.notify",
      commandId: CommandId.make(`thread-delegation-notify:${delegation.delegationId}`),
      threadId: delegation.sourceThreadId,
      messageId: MessageId.make(`thread-delegation-notice:${delegation.delegationId}`),
      delegationId: delegation.delegationId,
      targetMessageId: delegation.targetMessageId,
      targetThreadId: delegation.targetThreadId,
      outcome: delegation.state,
      completedAt: delegation.completedAt,
      createdAt,
    });
  });

  const processTarget = Effect.fn("ThreadCompletionReactor.processTarget")(function* (
    targetThreadId: ThreadId | null,
  ) {
    const pending = yield* delegations.listTerminalUnnotified(targetThreadId ?? undefined);
    yield* Effect.forEach(pending, notify, { concurrency: 1, discard: true });
  });

  const processTargetSafely = (targetThreadId: ThreadId | null) =>
    processTarget(targetThreadId).pipe(
      Effect.catchCause((cause) => {
        if (Cause.hasInterruptsOnly(cause)) {
          return Effect.failCause(cause);
        }
        return Effect.logWarning("thread completion reactor failed", {
          targetThreadId: targetThreadId ?? null,
          cause: Cause.pretty(cause),
        });
      }),
    );

  const worker = yield* makeDrainableWorker(processTargetSafely);

  const start: ThreadCompletionReactorShape["start"] = Effect.fn("ThreadCompletionReactor.start")(
    function* () {
      yield* forkParked(
        Stream.runForEach(orchestrationEngine.streamDomainEvents, (event) =>
          isTerminalSessionEvent(event) ? worker.enqueue(event.payload.threadId) : Effect.void,
        ),
      );
      yield* worker.enqueue(null);
    },
  );

  return { start, drain: worker.drain } satisfies ThreadCompletionReactorShape;
});

export const ThreadCompletionReactorLive = Layer.effect(
  ThreadCompletionReactor,
  makeThreadCompletionReactor,
).pipe(Layer.provideMerge(ProjectionThreadDelegationRepositoryLive));
