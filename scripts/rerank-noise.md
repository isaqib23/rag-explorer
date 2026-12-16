The RAG team added a chart of reported hallucinations to its weekly dashboard. The chart uses a rolling four-week average.

Reviewers tag RAG responses with suspected hallucinations in the feedback form. The audit group reviews these labels on Friday.

Reducing hallucinations in RAG was the theme of the internal workshop. Slides and attendance records are in the learning portal.

The monthly RAG report tracks how often users report hallucinations. Traffic varies significantly from weekday to weekend.

Set the overlap between chunks in the advanced settings menu. The default for this demonstration is twelve words.

Changing overlap between chunks requires a new indexing run. Existing experiments retain their original settings.

Compare overlap across chunks by exporting the token offsets to a spreadsheet. Select UTF-8 when importing the file.

The batch job rejected chunks with overlap greater than their length. A later update added a warning to the form.

Cosine similarity was calculated on Tuesday for the image collection. We saved the results in a compressed archive.

The dashboard rounds each calculated cosine similarity score to three decimal places. The downloadable report preserves precision.

A graph of cosine similarity by topic is available under analytics. Select two weeks to compare their distributions.

The nightly job that calculates cosine similarity moved to another server. It now starts an hour earlier.

MRR appears in the retrieval dashboard next to the latency graph. Hover over a point to see the number of searches that week.

Our search team measures MRR on each release. The release checklist links to historical results and the name of the reviewer.

The benchmark report lists MRR for each language. The quarterly comparison excludes languages with fewer than ten queries.

The MRR measurement job timed out last weekend. We restarted it using a smaller batch size and posted the results on Monday.

Combined keyword and vector search results appear in a single tab. Exporting the table requires a workspace account.

The team compared keyword results and vector results across three releases. The raw spreadsheets are archived by date.

Keyword and vector results can be downloaded as separate files. The exports share a document identifier and a timestamp.

The toolbar for combined keyword and vector results has a new icon. Opening a row displays the source file.

The scanned PDF failed to index because its password was missing. The owner resent the file without a password.

Before indexing a scanned PDF, confirm that the file is under the upload size limit. Larger files must be split into volumes.

The scanned PDF index is rebuilt every Sunday at midnight. During this time the previous index remains available.

The scanned PDF import queue now shows an estimated time to completion. Each task has a retry button.

The text embedding service uses a separate queue for batch jobs. Requests from the search page receive priority.

Text embedding costs are reported monthly. A team can set a spending alert in the billing dashboard.

An update to our text embedding endpoint reduced latency by a few milliseconds. The old endpoint will remain online for a month.

The text embedding job completed overnight. Logs include the language, file size and processing time.

The answer faithfulness check is available on the evaluation screen. Each run can be exported for later review.

A timeout interrupted the answer faithfulness check. The team reran the test after restoring the local model.

Answer faithfulness scores appear in the weekly quality report. The dashboard has a filter for model versions.

The answer review group met on Thursday to discuss faithfulness checks. The next meeting will focus on customer feedback.
