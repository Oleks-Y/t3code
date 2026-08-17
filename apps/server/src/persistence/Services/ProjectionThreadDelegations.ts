import {
  IsoDateTime,
  MessageId,
  ThreadCompletionOutcome,
  ThreadId,
  TurnId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { ProjectionRepositoryError } from "../Errors.ts";

export const ProjectionThreadDelegationState = Schema.Literals([
  "pending",
  "running",
  "completed",
  "failed",
  "interrupted",
  "discarded",
]);
export type ProjectionThreadDelegationState = typeof ProjectionThreadDelegationState.Type;

export const ProjectionThreadDelegation = Schema.Struct({
  delegationId: MessageId,
  sourceThreadId: ThreadId,
  targetThreadId: ThreadId,
  targetMessageId: MessageId,
  targetTurnId: Schema.NullOr(TurnId),
  state: ProjectionThreadDelegationState,
  requestedAt: IsoDateTime,
  completedAt: Schema.NullOr(IsoDateTime),
  notifiedAt: Schema.NullOr(IsoDateTime),
});
export type ProjectionThreadDelegation = typeof ProjectionThreadDelegation.Type;

export interface ProjectionThreadDelegationRepositoryShape {
  readonly upsert: (
    delegation: ProjectionThreadDelegation,
  ) => Effect.Effect<void, ProjectionRepositoryError>;
  readonly markRunningByTarget: (input: {
    readonly targetThreadId: ThreadId;
    readonly targetTurnId: TurnId | null;
    readonly observedAt: string;
  }) => Effect.Effect<void, ProjectionRepositoryError>;
  readonly settleByTarget: (input: {
    readonly targetThreadId: ThreadId;
    readonly outcome: ThreadCompletionOutcome;
    readonly completedAt: string;
  }) => Effect.Effect<void, ProjectionRepositoryError>;
  readonly listTerminalUnnotified: (
    targetThreadId?: ThreadId,
  ) => Effect.Effect<ReadonlyArray<ProjectionThreadDelegation>, ProjectionRepositoryError>;
  readonly markNotified: (input: {
    readonly delegationId: MessageId;
    readonly notifiedAt: string;
  }) => Effect.Effect<void, ProjectionRepositoryError>;
  readonly discardByThread: (input: {
    readonly threadId: ThreadId;
    readonly discardedAt: string;
  }) => Effect.Effect<void, ProjectionRepositoryError>;
}

export class ProjectionThreadDelegationRepository extends Context.Service<
  ProjectionThreadDelegationRepository,
  ProjectionThreadDelegationRepositoryShape
>()("t3/persistence/Services/ProjectionThreadDelegations/ProjectionThreadDelegationRepository") {}
