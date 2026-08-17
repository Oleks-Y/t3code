import { ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { getThreadMessageOriginPresentation } from "./thread-message-origin";

describe("getThreadMessageOriginPresentation", () => {
  it("keeps the saved source label and navigation target without a live source lookup", () => {
    const presentation = getThreadMessageOriginPresentation({
      kind: "thread",
      threadId: ThreadId.make("thread-deleted"),
      projectId: ProjectId.make("project-deleted"),
      threadTitle: "Deleted source thread",
      projectTitle: "Archived project",
    });

    expect(presentation).toEqual({
      accessibilityLabel: "Open Archived project, Deleted source thread",
      label: "From Archived project / Deleted source thread",
      threadId: ThreadId.make("thread-deleted"),
    });
  });
});
