Cosine similarity measures the angle between two vectors. Divide their dot product by the product of their lengths to obtain a score between minus one and one.

For unit vectors, cosine similarity equals the dot product. A matrix-vector multiplication scores every indexed passage in one operation.

Top-k retrieval returns the k highest ranked candidates. Increasing k can improve coverage while adding irrelevant text to the prompt.

Exact search compares the query with every vector. It provides a useful reference for evaluating faster approximate indexes.

Approximate nearest neighbor search visits a subset of candidates. Measure the fraction of exact neighbors recovered at a given latency.

BM25 ranks text using inverse document frequency, term frequency saturation and a correction for passage length. Rare matching words receive more weight.

Hybrid retrieval combines keyword and vector search. It can preserve an exact error code while also finding passages that paraphrase the question.

Reciprocal rank fusion adds a contribution of one divided by a constant plus rank for each result list. This avoids comparing raw scores on different scales.

A reranker reads the question and candidate passage together. Apply it to a small shortlist because scoring each pair separately costs more than a vector lookup.

Query expansion adds related terms or alternate spellings. An ambiguous expansion can shift results away from the user's original intent.

A minimum score threshold can reject weak matches. Calibrate the threshold separately for each model and dataset.

Similarity is a ranking signal, not a probability that an answer is correct. Inspect the actual text even when a score looks high.

Diversity selection balances relevance against similarity to already selected passages. It helps prevent near duplicates from filling the prompt.

Maximum marginal relevance subtracts a redundancy penalty from a relevance score. Adjusting the penalty changes how broadly the results cover a topic.

Metadata filtering can restrict retrieval to a product, language or version. Apply the filter before selecting the best results.

A graph index connects nearby vectors. Search moves through promising neighbors instead of scanning the entire matrix.

Chunk deduplication reduces repeated text before generation. Keep provenance for all copies when several sources independently support a claim.

A result's rank can change when documents are added. Even unchanged passages compete against the newly indexed material.

Retrieval failure occurs when the evidence exists in the corpus but does not reach the prompt. Inspect the ranked list and the final context separately.

Keyword search often struggles with synonyms. Semantic search can miss exact numeric values. Compare both on the same difficult questions.

A context budget limits how many retrieved passages fit alongside the question, instructions and expected answer.

For a small in-memory collection, an exhaustive NumPy scan can be simple to inspect. Measure latency as the number of rows grows.

A stable tie break makes repeated searches reproducible. Document order is one possible rule when candidates have identical scores.

Search logs can contain private questions. Limit retention and avoid recording raw inputs when aggregate measurements are enough.
