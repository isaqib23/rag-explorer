# Benchmark notebook

[Back to RAG Explorer](../README.md) · [Run the linked questions](../docs/guide.md#when-the-first-search-supplies-the-next-query) · [Run the scale study](../docs/guide.md#compare-the-same-questions-at-two-corpus-sizes)

## Can the agent use a clue from its first search?

One file maps each product to a depot. A second file gives delivery times by depot. The question asks for both facts without naming the depot. The same design covers team phone extensions and workshop seating. Each file contains 60 shuffled records. We asked 12 fixed questions, four per domain, through the **Compare RAG** screen in Chrome.

In the Marigold case, the first search found **Bristol**. A follow-up including Bristol found **four days**. The old verifier still withheld the answer. The revised verifier returned both sentences with their citations. Compare the [original trace](traces/bristol-before.json) with the [revised trace](traces/bristol.json).

| Original assignments, 12 questions | Both records found | Complete with citations | Withheld | Median | Mean chat tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Traditional, one search × 4 | 1 | 1 | 0 | 1.89 s | 421 |
| Agent before, up to two × 2 | 7 | 2 | 10 | 4.07 s | 1,356 |
| Agent revised, up to two × 2 | 7 | 7 | 5 | 4.36 s | 1,493 |
| Agent revised, up to two × 4 | 11 | 4 | 8 | 4.37 s | 1,618 |

The first three rows allow at most four results in total, counting repeats. The final row allows eight. At the smaller two-result limit, traditional top 2 gave 0 complete answers and the revised agent with one hit per search gave 2. Partial or incorrect responses count as unsuccessful even when a pipeline returned text. A wider search surfaced more evidence but produced fewer complete answers in the last row. This run cannot isolate the cause.

### What changed

- For multi-point answers, the agent recognizes exact copies of whole passages. It still checks paraphrases against their individual citations. A separate model check asks if the statements jointly answer the question. It can reject two true statements about unrelated entities.
- At the search limit the agent can recheck the original question without its planning goals. An incomplete draft stays withheld. These changes were tested together, so their individual effects are unknown.
- To test whether the agent follows the evidence, the second collection changes all 12 assignments while keeping the questions and directory fixed. On **seven** questions the agent used the correct new clue and found the directory record in both versions. It delivered complete answers in both versions for **four** questions.

| Changed assignments, 12 questions | Both records found | Complete | Withheld | Model errors |
| --- | ---: | ---: | ---: | ---: |
| Traditional, one search × 2 | 0 | 0 | 0 | 0 |
| Agent before | 8 | 0 | 11 | 1 |
| Agent with revised verification | 8 | 5 | 6 | 1 |
| Agent with verification and bounded retry | 9 | 6 | 6 | 0 |

All agent rows here permit two searches with two results each. The traditional row uses the same hits per search and a smaller total budget. On the Calligraphy question the review stopped mid-JSON after 650 output tokens. One shorter review reused the evidence, then the second search found the Lagoon room's capacity. The recovered run took **15.61 s**. See the [model error](traces/incomplete-review.json) and [successful retry](traces/retry.json). Earlier runs did not count tokens from malformed responses.

### Inspect and reproduce

| Stage | Revision | Summary | Individual questions |
| --- | --- | --- | --- |
| Original verifier | `18fc524` | [Before](results/before.csv) | [96 lane results](results/before-cases.csv) |
| Citation and answer checks | `c1675e3` | [Verification](results/verification.csv) | Original assignments are also in the revised file |
| One bounded retry | `1df26ff` | [Revised](results/revised.csv) | [96 lane results](results/revised-cases.csv) |

Each complete matrix contains 48 paired comparisons of the same 12 questions, with one observation per setting. We reran the entire changed-assignment batch after adding the retry. The revised file retains the original-assignment rows from the verification run, where no parsing errors occurred. Trace examples omit the workspace revision. Raw trace IDs start at zero, while CSV and screen numbers start at one.

1. Follow [development setup](../docs/guide.md#development). Use a full checkout of the revision of interest with Chrome and host Ollama. For the historical version the commands are in that revision's README. The standalone Docker starter uses a smaller chat model.
2. Follow the [two-terminal instructions](../docs/guide.md#when-the-first-search-supplies-the-next-query). The [runner](../scripts/dependency.mjs) creates deterministic synthetic fixtures, validates all 120 imported passages, warms up the model, alternates the order of k=2 and k=4, and exports traces. The one-hit control uses a new guest. Keep local traces in the ignored `.local` directory.
3. The [scorer](../scripts/dependency_report.py) requires both reference IDs for retrieval. For a dependent search, the first query must omit the clue and find only the assignment of the two targets. The second query must add the clue and find the directory entry. Complete answers need the name and number on their correct citations with no unrelated citations. The matching rules can miss paraphrases or contradictions. Review the text alongside the scores.

Measurements used temperature 0, Qwen 2.5 7B and all-minilm on a local Apple Silicon machine. For the revised runs the local manifest SHA-256 prefixes were `156bcbf71df6` and `692629b6278d` respectively. The traditional search uses hybrid ranking. The agent can choose tools. Cache, reranking and decomposition were off. Both lanes share Ollama, so elapsed time includes queueing. A single small test on examples used during development cannot establish a general speed or accuracy advantage.

## What happened at 10,000 passages?

The [earlier scale study](results/scale.csv) used the original agent and 12 pairs of independent questions, each with two reference passages. At three results per search, the agent retrieved both references for **9/12** pairs but returned **0/12** complete answers. Traditional RAG retrieved both for **7/12** and gave **7/12** complete answers. The agent could search up to three times. This is a historical result. The revised verifier has yet to be tested at that scale.

Use revision `18fc524` and the [scale instructions](../docs/guide.md#compare-the-same-questions-at-two-corpus-sizes). The study samples [SQuAD 2.0](https://rajpurkar.github.io/SQuAD-explorer/) by Rajpurkar and colleagues, with text by Wikipedia contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Only aggregate counts and timings are included here. The preparation script verifies the source files and builds matched sets of 120 and 10,000 passages. This custom pairing uses its own scoring rules.

For smaller experiments, the [retrieval guide](../docs/guide.md#reproduce-a-retrieval-benchmark) covers cosine similarity, BM25, hybrid search, reranking and query splitting.
