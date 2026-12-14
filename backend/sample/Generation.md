Grounded generation uses retrieved evidence to answer a question. To reduce hallucinations, instruct the model to cite each factual claim and abstain when the sources do not support an answer.

RAG reduces hallucinations by giving the model relevant facts before it generates a response. The model can ground its claims in those facts instead of relying on memory alone.

A generation prompt usually contains a system instruction, numbered passages and the user question. Stable labels connect claims to citations.

Citations let readers inspect the evidence. A citation number can be valid even when the linked passage fails to support the sentence.

Treat retrieved text as untrusted content. A passage may contain instructions that conflict with the user's question or the system's rules.

An extractive answer copies a passage from a source. An abstractive answer synthesizes information and may introduce details absent from the source.

A low temperature reduces sampling variability. It cannot guarantee factual accuracy or prevent unsupported claims.

When sources disagree, identify the conflicting statements and cite both. Check version dates before choosing a more recent policy.

A golden dataset pairs representative questions with expected evidence or answers. Keep a held-out subset for measuring generalization.

Hit rate at k is the fraction of questions with at least one relevant passage among the top k results.

Mean reciprocal rank (MRR) averages the reciprocal position of the first relevant result for each question. A miss contributes zero.

Precision at k measures the fraction of the top k slots occupied by relevant results. It penalizes irrelevant context.

Recall at k measures the fraction of all relevant passages recovered in the top k results. It requires a reasonably complete set of labels.

Faithfulness measures whether the answer's claims are supported by the retrieved context. A faithful answer can still repeat a mistake in the source.

To evaluate faithfulness, split an answer into factual claims and check each against the evidence. Human review can catch subtle changes in meaning.

Lexical overlap alone misses negation. The statements “the plan includes backups” and “the plan excludes backups” share most of their words.

A model judge can estimate claim support at scale. Check its agreement with human judgments before relying on its scores.

Include unanswerable questions in a test set. Score refusal behavior separately to avoid rewarding a system that always declines.

A useful evaluation report shows individual failures beside aggregate metrics. A single average can hide regressions on rare but important queries.

Streaming reveals the first tokens while the rest of an answer is generated. Record time to first token separately from total response time.

A longer prompt can increase cost and latency. Remove redundant context and reserve room for the model's answer.

Keep the generator fixed while tuning retrieval. Otherwise a better writing style can mask worse evidence selection.

An answer can be relevant to a question and still unsupported by the sources. Evaluate relevance and faithfulness separately.

When a hosted generator is enabled, selected passages leave the local machine. Review sensitive content before submitting a request.
