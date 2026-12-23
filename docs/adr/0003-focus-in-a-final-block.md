# The model states the focus in a block after the answer

The model writes the answer in Markdown and then a block with one line per page, `[[id]]: reason`, which the script removes from the text. An empty block, or one with only the word `none`, means that the KB does not have the answer. The prompt asks for `none`, because a small model sometimes skips a block it should leave empty. This needs no extra call, works with every provider and, if the block is missing or truncated, the answer survives.

## Considered Options

- **Only the citations in the text.** They do not give the reason. Moreover, when the KB does not have the answer, the model cites the closest pages, which would end up in the focus.
- **Everything in JSON.** If the text is truncated, the answer is lost too.
- **A dedicated call.** It costs time and tokens on every question.

## Consequences

If the block is missing, the citations in the text are used, without a reason. The model is never called again to correct itself.
