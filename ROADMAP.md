# Roadmap

These are proposed experiments. The [published runs](benchmarks/README.md) provide a baseline for deciding what to keep.

## Next experiments

- [ ] **Contradictory records.** Give the agent two plausible values for the same entity and a dated correction. Check whether it cites the valid version or explicitly asks for clarification when the evidence is ambiguous.
- [ ] **Harder verification.** Compare the revised verifier on independent questions and on linked questions from a held-out set. Count incorrect answers as well as unnecessary refusals.
- [ ] **Wider retrieval.** Explain why four passages per search produced more evidence but fewer complete answers than two on the linked questions. Compare deduplication and reranking at the same final context limit.
- [ ] **Model size.** Repeat with both the starter 1.5B model and the 7B benchmark model. Publish repeated trials, cold starts and warm runs separately.

## After those results

- [ ] Route each query between a single search, split questions and agentic retrieval. Compare total tokens per correctly cited part at matched recall.
- [ ] Show the point where a source was lost during parsing, chunking, ranking, generation or review in the evaluation screen.
- [ ] Make shared reports safer with a preview that omits source text, filenames and questions by default.

Suggest a change with a reproducible example and a measurable success criterion. See [Contributing](CONTRIBUTING.md).
