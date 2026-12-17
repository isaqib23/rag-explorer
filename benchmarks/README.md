# Benchmark notebook

[Back to RAG Explorer](../README.md) · [Run the linked questions](../docs/guide.md#when-the-first-search-supplies-the-next-query) · [Run the scale study](../docs/guide.md#compare-the-same-questions-at-two-corpus-sizes)

## Table-first search

Can a simple table lookup replace the first search? We used the same 12 synthetic questions and 60 directory paragraphs as the linked lookup study below. The 60 assignments were now rows in three two-column CSV files. Each question contained a unique product, service or workshop name. The table supplied only a depot, team or room. Delivery times, phone extensions and seat counts were in the text directory.

We changed all 12 assignments and repeated the questions without changing the directory. Each pipeline saw the same 120 records per collection. The totals cover **12 questions tested twice**, with one run per assignment and pipeline.

| Pipeline | Both records retrieved | Complete cited answers | Withheld | Median time | Mean chat tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Traditional, one hybrid search × 4 | 1/24 | 1/24 | 1 | 0.947 s | 416 |
| Exact CSV lookup + one hybrid search × 3 | 24/24 | 24/24 | 0 | 0.978 s | 370 |
| Agent, up to two searches × 2 | 0/24 | 0/24 | 24 | 3.046 s | 1,199 |

![Chrome comparison of traditional RAG, an exact CSV lookup followed by hybrid retrieval, and the agent on a shipping question](../docs/table-first.png)

**Example.** The [original Summit trace](traces/summit.json) shows the lookup finding Milan, then 11 days. In the [reassigned trace](traces/summit-changed.json), the same question yielded Dublin and 13 days. Traditional retrieval returned a 14-day passage for another depot both times. The agent declined both answers.

**Why the agent struggled.** In 13 runs it stopped before repeating a search. In the other 11 its second search targeted the tables, where the numerical answer was absent. Eight of those runs used the table search twice and three switched from hybrid to tables. The agent could use full-text table search. Only the table-first pipeline had an explicit rule to join a unique CSV key to a value and then search non-CSV sources.

**What this measures.** The lookup pipeline matched the key without a model call. It searched with the linked value and its column heading, discarded candidates missing that value and required citations to both sources. The median exact lookup took 0.044 ms, excluding index construction. The end-to-end median includes embedding, retrieval and answer generation. The original 12 yielded 12, 1 and 0 complete answers for table-first, traditional and agentic respectively. After reassignment those counts were 12, 0 and 0.

This design favors clean, uniquely keyed data and a known relationship between sources. It tests the lookup and routing rule together. It does not establish a general advantage on unstructured questions. The older prose study used different input formatting and ran pipelines concurrently. Its timings are not directly comparable. In three separate Chrome checks outside the scored set, the lookup withheld answers for a duplicate key, a near match and a missing directory entry.

### Reproduce the three-way run

Use the current main branch with [development dependencies](../docs/guide.md#development), Chrome, and the [isolated benchmark server on port 18793](../docs/guide.md#when-the-first-search-supplies-the-next-query). In the second terminal run these commands instead of the two-lane experiment.

```sh
node scripts/dependency.mjs --table-first
uv run python -m scripts.table_report
```

We used all-minilm and Qwen 2.5 7B locally. The Chrome runner verifies all imported passages, excludes a warmup per collection and exports traces. The three pipelines run sequentially in rotating order, each starting first four times per collection. Cache, question splitting and cross-encoder reranking were off. The scorer checks the four-result budget before the linked-value filter, counts both named facts with the correct citations and records abstentions and errors. We reviewed the returned lookup answers against the source facts.

Compare `.local/table-first/summary.csv` and `comparison.csv` with the published [summary](results/table-first.csv) and [72 per-pipeline results](results/table-first-cases.csv). The two trace examples omit workspace revision IDs. [Try a small example in the app](../docs/guide.md#compare-a-table-lookup-with-both-pipelines).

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
