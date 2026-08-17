import type { ThreadMessageOrigin } from "@t3tools/contracts";

export interface ThreadMessageOriginPresentation {
  readonly accessibilityLabel: string;
  readonly label: string;
  readonly threadId: ThreadMessageOrigin["threadId"];
}

export function getThreadMessageOriginPresentation(
  origin: ThreadMessageOrigin,
): ThreadMessageOriginPresentation {
  return {
    accessibilityLabel: `Open ${origin.projectTitle}, ${origin.threadTitle}`,
    label: `From ${origin.projectTitle} / ${origin.threadTitle}`,
    threadId: origin.threadId,
  };
}
