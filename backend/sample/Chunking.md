Chunking splits long documents into smaller passages that can be embedded, searched and cited independently. Each passage should contain enough context to stand on its own.

Chunk overlap repeats words from the end of one window at the beginning of the next. This preserves context when an important sentence crosses a boundary.

The stride of a sliding window equals chunk size minus overlap. A 100-word window with 20 words of overlap advances 80 words at a time.

Large chunks can dilute the signal of a specific fact. Small chunks can lose a qualifier or a definition that appears in the previous paragraph.

A paragraph boundary is a useful first split for prose. Apply a smaller sliding window inside paragraphs that exceed the target length.

Sentence splitting reduces fragments. Watch for punctuation in abbreviations, URLs and decimal values before treating a period as the end of a sentence.

Recursive splitting tries headings, paragraphs and sentences in order. It falls back to a fixed window when a section remains too long.

Semantic chunking identifies topic changes by comparing neighboring sentences. A sudden drop in similarity can mark a useful boundary.

For code, preserve the function signature and its docstring. Separating them can remove information needed to interpret parameter names.

For a table, attach column names to each row. A number like 42 has little meaning without its units and column header.

PDF extraction can interleave columns. Inspect a few extracted passages against the original page before trusting an index built from a complex layout.

Scanned PDFs contain images of text. Optical character recognition converts those images into searchable text before chunking.

Keep page numbers in metadata. Showing the page next to a citation helps readers find the exact paragraph in the original PDF.

Database imports should preserve the table name and primary key. A row number alone may change when rows are inserted or deleted.

A JSON array can be split by record. Nesting related fields together keeps attributes attached to the correct entity.

Normalize whitespace to avoid repeated blank lines in a prompt. Preserve indentation when working with source code or formatted tables.

Repeated headers and footers can dominate search results. Remove boilerplate while retaining information such as the document version.

High overlap increases the number of vectors and produces near duplicates. Check how much of the final context repeats the same sentences.

Adding a section heading to a passage can resolve pronouns and explain the topic. Store the heading separately when exact quotes matter.

A word count differs from a tokenizer's length. Rare names, symbols and non-English scripts may require several tokens per word.

Character offsets provide stable links back to an unchanged source. If extraction normalizes text, retain a mapping to the original positions.

Parent-child retrieval indexes short child passages and returns their surrounding parent section. This combines focused search with a wider reading window.

For transcripts, speaker turns make useful boundaries. Include timestamps so that an answer can point to the original recording.

Compare chunk sizes on questions whose answers appear near section boundaries. Measure both retrieval quality and the cost of the added context.
