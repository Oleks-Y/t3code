# Agent thread messaging

An agent can work with other threads in the same T3 Code environment. It can list active threads,
read a bounded part of a thread, send a task to an existing thread, or create and start a thread in
a project.

## Message delivery

A sent message starts a normal user turn in the target thread. If that thread already has a running
agent, T3 Code uses the normal steer behavior. If the thread is idle or snoozed, the message uses
the normal wake behavior.

The sender receives an `accepted` result after T3 Code records the request. This result does not
mean that the target agent finished the work. When the target later finishes, fails, or is
interrupted, T3 Code adds a result card to the sender thread. The card opens the target thread. The
thread list also shows **Result** until the sender is reviewed.

Agent-sent messages show **From project / thread** above the message. Select this label to open the
source thread. T3 Code saves the source names with the message, so the label stays readable if the
source is later renamed, archived, or deleted.

An agent can use `thread_read` to inspect the latest messages in an active or archived thread. The
read is paged by completed turns and has fixed message-text limits. It does not expose activities,
approvals, tool payloads, plans, checkpoints, attachment bytes, or deleted threads. Image attachment
names, media types, sizes, and IDs can appear with a message.

## Limits

- An agent can only use threads and projects in its current environment.
- The target must be active for sends. An agent can read archived threads, but it cannot read
  deleted threads.
- A thread cannot send a message to itself.
- One message or initial task can contain up to 32 KiB of text.
- A created thread uses the selected project's main workspace. It does not create a Git worktree.
- Agent actions are explicit. T3 Code does not automatically wait for a reply or forward replies.
  A completion notice tells the sender that the target stopped. The sender must use `thread_read`
  to inspect the result.

The target thread keeps its own runtime and interaction policy. A new thread uses the target
project's default model when one is set, and it inherits the source thread's runtime and interaction
modes.
