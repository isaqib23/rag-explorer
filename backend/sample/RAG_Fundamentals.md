Retrieval-augmented generation (RAG) reduces hallucinations by grounding a language model's answer in relevant passages retrieved from a knowledge base. The model can cite those passages and decline to answer when the evidence is missing.

A RAG pipeline connects search to text generation. The retriever finds relevant chunks, a prompt combines them with the question, and the generator writes an answer conditioned on that context.

RAG separates stored knowledge from model weights. Updating the index can make a new policy available immediately without another round of training.

An answer can sound plausible and still be false. A hallucination occurs when a model invents information or presents an unsupported claim as fact.

Retrieval helps with recent information. A release note written after training can still be supplied to a model as evidence at query time.

A knowledge base is the set of sources available to the retriever. Include ownership, revision dates and identifiers alongside the text.

Ingestion happens before a user asks a question. It converts source material into searchable chunks and associates each chunk with its origin.

At query time the system embeds the question, looks up nearby vectors and returns the original text attached to the best matches.

A document identifier should survive changes to a file name. A separate revision identifier helps resolve a citation against the right version.

Fine-tuning changes model weights using examples. Retrieval supplies information at inference time. A team can use fine-tuning for style and retrieval for current facts.

A closed-book answer uses only the model's internal knowledge and the current conversation. Comparing it to a grounded answer can expose missing evidence.

In a support assistant, the retriever might find the return policy for a specific region. The generator can then explain the rule and link to the relevant section.

Multi-hop questions require multiple pieces of evidence. First identify the product family, then retrieve the policy for that family.

A query rewrite makes follow-up questions independent. Replace “What about the second one?” with the actual name of the second item from the conversation.

Source quality places a ceiling on answer quality. An incorrect handbook can yield a faithful but inaccurate response.

Missing evidence is a valid outcome. An assistant should say which information is unavailable and ask for a more specific question when appropriate.

Treat access control as part of retrieval. Filter documents by user permissions before selecting candidates or assembling the context.

A retrieval trace records the question, chosen sources, similarity scores and final prompt. Inspect the trace to separate search failures from writing errors.

When comparing systems, keep the collection and test questions fixed. Change a single parameter so that differences are easier to interpret.

Latency includes query encoding, search, prompt construction and decoding. Time each stage to find the source of slow responses.

An index snapshot ties a run to an exact version of the collection. Replaying a query on a newer snapshot can produce different matches.

Structured fields can narrow a broad question. A date range or product filter often resolves ambiguity before semantic ranking begins.

A local deployment can keep documents and vectors on the same machine. Sending selected passages to a hosted language model changes that privacy boundary.

One retrieval pass often works for simple factual questions. More complex tasks may need a second search informed by the first result.
