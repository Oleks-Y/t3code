import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";

export interface ThreadCompletionReactorShape {
  readonly start: () => Effect.Effect<void, never, Scope.Scope>;
  readonly drain: Effect.Effect<void>;
}

export class ThreadCompletionReactor extends Context.Service<
  ThreadCompletionReactor,
  ThreadCompletionReactorShape
>()("t3/orchestration/Services/ThreadCompletionReactor") {}
