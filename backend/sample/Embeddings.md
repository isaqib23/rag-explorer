An embedding is a numeric vector representing a piece of text. A semantic encoder learns to place passages with similar meanings near one another.

Use the same embedding model for questions and documents. Two models can produce equal vector lengths while using incompatible coordinate systems.

Embedding dimensions are learned features. Individual coordinates generally do not correspond to named concepts that a person can interpret directly.

A sentence encoder maps variable-length text into a fixed-length vector. This makes it possible to compare a short question with a longer passage.

Ollama can run an embedding model locally. Its embed endpoint accepts a batch of input strings and returns one vector for each string.

Batching reduces the overhead of repeated model calls. Increase batch size gradually while measuring memory use and throughput.

A model's context limit applies during encoding. Truncation can silently remove the answer near the end of a passage, so inspect long inputs.

Normalize a vector by dividing each coordinate by its Euclidean length. After normalization its squared coordinates sum to one.

The zero vector has no direction. Skip empty passages or define a safe zero score to avoid division by zero during normalization.

Dense embeddings can connect synonyms such as automobile and car. Their similarity depends on the examples seen during training.

Sparse representations store weights for terms. They often work well for identifiers, abbreviations and exact product names.

TF-IDF increases the weight of a term that occurs often in one passage and rarely across the collection. Common terms receive less emphasis.

Feature hashing maps text features into a fixed number of buckets. Different terms can collide, which introduces occasional false matches.

A multilingual encoder aims to place translations in a shared space. Test it with the language pairs used in the actual collection.

Some encoders expect different prefixes for queries and documents. Follow the model's training convention when preparing each input.

Principal component analysis (PCA) projects high-dimensional vectors onto directions of high variance. A two-dimensional view loses information.

A projection can place unrelated points close together. Use similarity in the original embedding space to rank passages.

A float32 vector needs four bytes per coordinate. Multiply by the number of dimensions and chunks to estimate raw matrix storage.

Quantization stores coordinates at lower precision. Measure the change in nearest neighbors before choosing a compact representation.

Embedding caches can reuse unchanged text. Include the model revision, preprocessing settings and text digest in the cache key.

Switching models requires re-embedding the collection. Keep the old index available until the replacement has been built and tested.

An embedding map can reveal groups of related passages. Inspect the text behind a cluster before assigning it a topic.

Domain-specific vocabulary can confuse a general encoder. Include real abbreviations and specialized phrases in retrieval tests.

Local vector generation removes the need to send text to a hosted embedding provider. Protect stored vectors as sensitive derived data.
