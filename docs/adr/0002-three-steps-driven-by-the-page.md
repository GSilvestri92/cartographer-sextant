# A question is three calls driven by the page

The page calls "search", "answer" and "graph" in sequence, instead of a single tool that does everything. A plugin script cannot send updates halfway through, and without `try` an error also loses the work that had already succeeded. With three calls the user sees the pages found while waiting, retries only the step that failed, and each step has its own `call_timeout`.

## Consequences

- Search and answer are two separate tools, with no single tool that joins them.
- Between one step and the next the only slot for scripts is released, and the other plugins can work.
- Between "search" and "answer" the page carries the ids, not the texts: a message can weigh at most 64 KiB. The pages are read again.
