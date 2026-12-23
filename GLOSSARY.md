# Sextant

Sextant answers a question by reading a KB and shows the answer together with the part of the graph it is based on.

## Language

**Focus**:
The pages on which the model says it based the answer, each with its reason. They are the initial seeds of the graph in Inset.
_Avoid_: sources, results

**Page read**:
A page given to the model to answer from. It may not be part of the focus.
_Avoid_: source, candidate

**Citation**:
A pointer to a page inside the text of the answer.
_Avoid_: reference, link

**Reason**:
The sentence with which the model explains why a page is in the focus.
_Avoid_: explanation, score

**Step**:
One of the three parts of a question: search, answer, graph.
_Avoid_: round, phase, model call

**Destination**:
Where the text of the pages read goes: local, if it stays in your network, or cloud. It is declared by whoever configures the model.
_Avoid_: provider, backend
