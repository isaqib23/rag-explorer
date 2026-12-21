# RAG Explorer guide

[Quick start](../README.md) · [Benchmarks](../benchmarks/README.md) · [Contributing](../CONTRIBUTING.md)

## Use Ollama on the host

For the one-command installation, use the [standalone launcher](../README.md#quick-start). The instructions here use a separate Compose project with its own database and a host Ollama server. Use this option for GPU acceleration on a Mac, optional Groq generation or the model arena. Both installations default to the same port, so choose a different port when running both. For local AI features, start [Ollama](https://ollama.com/download) on the host and download the models you want.

```sh
ollama pull all-minilm
ollama pull embeddinggemma
ollama pull qwen2.5:1.5b
ollama pull qwen2.5:7b
```

The first model embeds documents. The second lets you compare models and rerank results. Qwen handles local answers, question drafts, rewriting, follow-up decisions and claim checks. Without Ollama, a new starter workspace falls back to TF-IDF and you can still use quoted answers in RAG Explorer. Chat needs a running local model for generated answers.

The example environment uses Qwen 2.5 7B for chat and 1.5B as the alternate. Swap `CHAT_MODEL` and `ALTERNATE_CHAT_MODEL` to prefer the smaller model. With no environment file, Compose defaults to the smaller model. Both models must be installed for a full Arena comparison.

For a fresh checkout, copy [.env.example](../.env.example) to `.env` and set a private `POSTGRES_PASSWORD` before the first launch. Keep that password with the database volume. Compose uses a development default when it is blank.

```sh
docker compose up --build -d --wait
```

On Kiri, use `docker --context kiri compose up --build -d --wait`. Open [RAG Explorer](http://127.0.0.1:8792). Change `RAG_PORT` to use another port. Compose reaches Ollama at `host.docker.internal:11434`. Set `DOCKER_OLLAMA_URL` if your Docker host uses a different address.

**Keep your work.** Use the account icon to create a local account before clearing cookies or switching browsers. Registration keeps your guest workspaces. Guest access depends on a 30-day browser cookie. Use the workspace menu labeled **Getting started** to create a separate collection for your files.

## Ask your documents

1. Open [Ask Documents](http://127.0.0.1:8792/#ask). Upload a file or try a sample question. A single uploaded file is selected automatically. For a batch, select a document in the sidebar or search all documents. On a phone, use the filter icon beside **Documents**.
2. Type your question and press Enter. Use Shift+Enter for a line break. Ask a follow-up such as “What is the annual limit?” Chat can use up to three earlier questions to clarify the topic.
3. Open a numbered citation or source row to see the passage. For PDFs with page-aware chunks, choose **View original PDF page**. Check figures and conditions against the original, especially when tables span rows or pages.
4. Choose **Inspect in RAG Explorer** to see the original result, its search scores and **Explain this answer**. Running the query again uses Playground settings without chat history. Return to **Ask Documents** to continue your conversation.

**Saved chats** lets you resume or delete a conversation. Each submitted chat turn saves the question, response, retrieved context and search trace in your workspace. **New chat** leaves earlier conversations in Saved chats. If you rebuild the index, earlier conversations become read-only so a citation cannot silently open a different passage. Removing a document leaves any saved chats and experiment results that refer to it. Delete chats separately when needed. The Playground's short run history stays in the current tab.

### Reading and comparing files

- Select one PDF and choose **Read PDF**. Turn pages beside your conversation or open a citation and choose **Read beside chat**. Click the page to enlarge it.
- Select a document and choose **Summarize** for an overview with citations. This samples up to 12 passages spread across the file, favoring dates and key terms. Check the full document for omissions.
- Use **Compare documents** to ask the same question of two files. Leave the question blank to compare summaries. Each side searches only its chosen file. Comparisons are temporary. **Print / PDF** uses the browser print dialog for the current conversation.
- The importer pairs table values with their column headers in supported PDFs and Office files. For older PDFs, open **RAG Explorer → Knowledge base → Refresh PDF tables**. This rebuilds the index using the original saved PDFs and archives earlier chats. Import older Office files again to use the new parser.

![Comparing two synthetic benefits tables, with separate citations for each](compare-documents.png)

Ruled tables work best. Borderless grids, merged cells and scanned tables may lose row boundaries. Scans still use OCR. Review the original page when the layout matters. For an explicit coverage percentage in a matching row, chat can quote the coverage column directly. A copay alone never supplies that percentage.

Chat combines keyword and vector search over the selected files. It uses a separate local answer prompt, even when the Playground uses Groq. It checks cited passage numbers and figures against the supplied text. English coverage questions get an additional check for nearby payment or exclusion language. If only definitions are found, chat can show **More evidence needed** and the closest passages. A second local call checks each generated point against its cited passage. The UI separates potentially unsupported claims and labels any incomplete review. These checks can miss qualifications or misread a table. A missing answer does not establish that a benefit is excluded.

## Five minutes in the Playground

Open [RAG Explorer](http://127.0.0.1:8792/#explorer) and choose **Playground**.

![Playground with a cited answer, five processing stages, a vector map and the five closest passages](playground-1440.png)

1. Run **How does RAG reduce hallucinations?** Click the numbered citation to read its passage. Hover, tap or keyboard-focus a **?** for help.
2. Open **Explain this answer** for the question, context, ranking decisions, stage timings and answer usage. With a generated answer you can ask the local model to check each claim against its own citations.
3. Click **Retrieval** to compare cosine, BM25 and hybrid rankings. Open a result to inspect its word range and see how individual vector coordinates contribute to cosine similarity.
4. In **Vector space**, switch from source groups to PCA in two or three dimensions. Rotate the 3D view or try the similarity heatmap. The map is a projection. Ranking uses the full vectors.
5. Try **Pipeline settings → Filters & advanced search**. Restrict the sources, add a minimum cosine score or try a different search path. Watch what changes in the trace. A high cutoff can leave the model without evidence.
6. In **Evaluation**, run the starter questions. Compare three embedding models or find a chunk size and overlap. Select a result, check individual misses, then apply its settings to the Playground.

![Evaluation with six chunking trials, the prior run and question-level metrics](evaluation.png)

## Compare traditional and agentic RAG

The [linked lookup study](../benchmarks/README.md) shows why retrieval and answer verification have separate scores. Multi-point agent answers use an exact match for unchanged whole passages and model checks for other claims. The agent checks whether the statements together answer the question. An invalid JSON evidence review gets one short retry per run using the same passages. Rejected claims, missing links and exhausted budgets can still produce no answer.

If the claims have support but the answer is incomplete, the agent can try one revision per run. For two to four clearly separate questions it drafts one cited point per part from the same passages. For a single short answer it can try the full cited passage. Look for **Redraft part**, **Verify claims** and **Check answer** in the trace. The revision uses no additional searches. Its model calls count toward time and tokens. A missing part, failed citation or invalid review still prevents approval.

Open [Compare RAG](http://127.0.0.1:8792/#compare) with Ollama running. In the starter workspace, select **Try a two-part question with one hit per search** and **Run both**. Watch what happens when the first passage answers only one part. Then increase **Hits per search** to three and run again. Sometimes a single search finds everything the agent needs.

Both sides start together with the same question, local model, workspace revision, document selection and number of hits per search. This view has its own controls and leaves Playground settings unchanged.

| Traditional RAG | Agentic RAG |
| --- | --- |
| Searches once with the chosen ranking method. | Plans evidence goals and chooses the tool, query and optional document for each search. |
| Generates cited points from those matches. | Checks for missing evidence, can change tools and checks each draft claim against its cited passage. |
| Stops after the first answer attempt. | Stops when checks pass, when the next search repeats or after one to five searches. Can return an inconclusive result. |

The agent can use vector, keyword, hybrid and graph search. When available, it can search imported web pages and use SQLite full-text search over imported table rows. The tools stay within the selected workspace and source scope. The agent cannot browse arbitrary URLs or execute model-written SQL. Its context keeps up to ten passages, each limited to 850 characters. Model checks and name matching can miss errors or reject relevant evidence. Open passage numbers to check the sources yourself.

Each timeline shows operations as they start and finish. Time includes model loading and queueing on the shared Ollama server. Token totals cover the local chat calls, including planning and verification. **Stop both** cancels the streams and prevents further steps. A call already running in Ollama may finish. **Export trace** downloads a JSON file with the question, settings, decisions, chunk IDs and answers. Treat exports as private when using sensitive data.

### Compare a table lookup with both pipelines

Use a separate workspace with a two-column CSV and a text document. For example, upload a file called `routes.csv` containing the following rows.

```csv
Product,Depot
Summit,Milan
Marigold,Bristol
```

Upload `times.txt` with “Delivery from the Milan depot takes 11 days.” and “Delivery from the Bristol depot takes 4 days.” in separate paragraphs. Choose **All documents** in Compare RAG and enable **Include table lookup**. Ask “Which depot ships Summit and how many days does delivery take?” and select **Run all three**.

The lookup matches a unique first-column key in the question, ignoring case. It searches non-CSV sources for the second-column value and column label, such as “Milan Depot”. It keeps only hits mentioning that value. Open the row and passage numbers to inspect the link.

Use **Sections** chunking and keep each row intact. All CSV files in this workspace should have two populated columns with headers. Use letters, digits, underscores, spaces or hyphens for keys. Avoid sensitive identifiers, embedded field separators and long values. Missing keys, duplicate keys, several matching keys or no linked evidence can produce an inconclusive result.

This mode caps each pipeline at four results and runs them sequentially in rotating order. Splitting is unavailable during this comparison. Turning table lookup off restores your previous limits. [See the benchmark](../benchmarks/README.md#table-first-search).

### Measure repeated searches

**Cache retrieval** is off by default. Turn it on and repeat a question. A hit reuses ranked chunk IDs and their scores, skipping query embedding and ranking. Planning, answer generation and checks still run. Each workspace index keeps at most 128 results in memory, separated by pipeline, exact query, tool, source scope and hit count. Rebuilding or evicting the index drops its cache. Switching caching off bypasses reads and writes while retaining earlier entries.

**Retrieval** sums elapsed time across the searches, including query embedding, ranking, trace handoffs and context assembly. Compare this with elapsed time for the full pipeline. The export records each search as a hit, miss or bypass, with its duration. To measure a warm cache, first let the model load and prime the cache, then alternate runs with caching on and off. Check that the searches and answers match before comparing medians.

**Step timeout** defaults to 60 seconds. Each pipeline independently stops when a step exceeds the limit, including model queue time. The trace names the step. An in-flight local call may still finish, and token counts only include calls that reported usage. This limit applies to live comparison steps. The optional faithfulness review runs separately.

### Try query decomposition

Enable **Include split questions** and select **Run all three** to add a middle option. Clear independent questions split locally using English punctuation and question words. For ambiguous compound questions, the local model can propose up to four parts. Each part uses the selected baseline method, source and hit count. The pipeline combines distinct matches and writes one answer.

If any part lacks a strong match, the agent gets the existing evidence and the weak parts. Its search budget starts after the initial searches. A strong match needs at least half of the query terms after stop-word removal and cosine similarity of at least 0.35. BM25 only uses the word check. These are heuristic cutoffs. Try the same question at different hit counts, since splitting can retrieve more passages overall.

Select **Check faithfulness** after a three-way run. The local model checks each question part against the full answer for coverage, then checks each answer point against its own citation for faithfulness. An abstention has no points to score. These model estimates can be wrong. Review calls are excluded from the displayed run times and token counts. **Export trace** includes the individual verdicts.

## Workbench

Open **RAG Explorer → Workbench**. All three tools use the selected workspace. Choose a single source to narrow the search.

- **Model Arena** runs the same document question with both configured local models. Compare answers, citations, generation tokens and elapsed time. Loading a model can affect timing. The verification step is included in elapsed time.
- **Pipeline builder** lets you click or drag optional steps onto the pipeline. Steps are placed in execution order. Choose a search strategy, ranking method, result count and answer mode. Replay a recent question to compare the original answer and retrieved passages with the new result. Inspect a run to open it in the Playground.
- **Knowledge graph** shows up to 60 detected names and terms. Choose a concept and click one of its strongest connections to read the passages that mention both. Names are identified with text patterns and links count co-mentions.

![Knowledge graph with a selected link and the passages supporting it](knowledge-graph.png)

## Bring your own sources

Drop files together in **Knowledge base**. You can add a tag to an import. Use **Replace collection** to replace the current documents after a successful build. An invalid batch leaves the previous index in place. The importer detects duplicate content even when a file has a new name. It reuses embeddings for unchanged model inputs and recalculates TF-IDF when the corpus changes.

| Input | What gets indexed |
| --- | --- |
| PDF | PyPDF2 reads selectable text. Poppler and Tesseract handle pages without a text layer. Open a page citation to inspect the highlighted text. |
| Word, Excel, PowerPoint | Text from DOCX, XLSX and PPTX files |
| UTF-8 TXT or Markdown | Paragraphs separated by blank lines |
| CSV, JSON or JSONL | Rows with column names, JSON items or individual lines |
| SQLite snapshot | Regular table rows from a checkpointed DB, SQLITE or SQLITE3 file, excluding binary columns |
| Public HTTPS page | Static HTML from up to five pages on one host, subject to crawling rules |

The image includes English and Arabic OCR. Native development needs Poppler utilities and Tesseract language data for scans. Set `OCR_LANG=eng+ara` to use both languages natively. Check scan accuracy against the original. An Apple metadata file renamed to PDF has no pages to read.

Limits include 10 MiB per file, 40 files, 2 million extracted characters, 3,000 chunks and 8,000 characters per chunk. The UI counts from 1. JSON IDs and offsets start at 0 with exclusive end offsets.

## How retrieval works

- **Chunking** uses words. Keep source sections intact, slide a window across the document, or favor sentence boundaries where neighboring embeddings change direction. Size minus overlap gives the fixed-window stride. Contextual embeddings add the source, location and preceding words. Long embedding inputs are split, combined by character-weighted averaging and normalized.
- **Cosine** uses an exact NumPy matrix-vector product after normalization. **BM25** uses term frequency, document frequency and length normalization. **Hybrid** adds 1 / (60 + rank) for each positive signal, with equal ranks for ties.
- **Filters** apply document, tag, date and minimum cosine constraints. The minimum is a similarity cutoff. It does not measure the probability of a correct answer. A local model can rewrite the search query before ranking.
- **Graph search** follows links between passages sharing distinctive words. **Multi-hop** searches again using bridge terms. **Local agent** lets Ollama choose whether to issue one follow-up query. **Corrective search** falls back to hybrid scoring for weak results.
- **Second embedding** blends the original signal with a second embedding model's score on a shortlist. **Include surrounding text** expands a result by up to 60 words on either side before answering.

### Try cross-encoder reranking

In **Workbench → Pipeline builder**, select **Cross-encoder**, **Top 3** and **Local answer**. The first search finds up to 20 eligible passages. MiniLM scores each passage together with the question, keeping the best three for the prompt. Use **Inspect run → Explain this answer** to see how the original ranks changed. Scores indicate relative relevance. A high score does not guarantee that every part of a question has evidence.

In Playground and Evaluation, use **Filters & advanced search → Rerank results**. In Compare RAG the **Cross-encoder** checkbox applies to every lane and each search uses its own query. Cache hits reuse the final ranking. A multi-search pipeline can combine passages across searches.

Docker downloads a pinned [MS MARCO MiniLM model](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L-6-v2) and tokenizer during the build and checks their SHA-256 digests. For native development, run `uv run python -m backend.cross_encoder` once to install the weights. Pair scoring runs locally on CPU. The tokenizer truncates long question and passage pairs at 512 tokens. Only the scoring input is truncated.

### Keep evidence for each part of a question

In **Workbench → Pipeline builder**, enable **Split question** and **Cross-encoder**, then choose **Hybrid (RRF)**, **Top 3** and **Local answer**. Try “How does RAG reduce hallucinations, and what does MRR measure?” The result lists the passages kept for each part. Open **Inspect run → Explain this answer** to see how the ranks changed. In Playground and Evaluation choose **Split question** under **Search strategy** and **Cross-encoder** under **Rerank results**.

The splitter uses punctuation and question words for clear cases. For ambiguous wording the local model can propose up to four standalone questions. Each part uses the same document filters and gets its own shortlist of up to 20 matches. A two-part question can therefore require 40 pair scores. The system keeps the best match for each part, then alternates through the rankings and removes duplicate passage IDs. **Top K** limits the total sent to the answer model. A warning explains when K is too small for the distinct first matches. The existing **Compare RAG** view still uses its separate per-search limit and agent fallback.

Single questions go through one search. For multiple parts the trace also computes the original question's vector and rankings for comparison. This takes time and contributes no passages to the answer. The final merged score is one divided by the passage's position. Check the citations even when every part has a match. A highly ranked passage may be related without containing the needed fact.

## Evaluate an experiment

Write up to 50 questions, import JSON, or ask the local model to draft examples. Review each draft against its original passage. Each evidence phrase must appear in at least one chunk. Matching ignores case. Any chunk containing a labeled phrase counts as relevant.

```json
[
  {
    "question": "How is cosine similarity calculated?",
    "evidence": ["cosine similarity measures", "cosine similarity equals"]
  }
]
```

| Metric | Per question |
| --- | --- |
| Hit rate @ K | 1 if any relevant passage appears in the first K results, otherwise 0 |
| MRR @ K | Reciprocal of the first relevant position, or 0 on a miss |
| Precision @ K | Relevant results divided by K, counting empty slots |
| Recall @ K | Relevant results divided by all labeled chunks |
| Faithfulness | Share of factual claims judged supported by retrieved passages. Extractive mode checks a verbatim quote. |

Scores average across questions. Faithfulness excludes answers without judgeable claims. A quote can be irrelevant and model judgments can be wrong. Verify important claims against the original. Changing chunk boundaries can change the number of labeled chunks.

Trials run on temporary indexes. For chunk and model comparisons the star marks the highest mean of MRR, precision and recall. **Optimize retrieval** tests cosine, BM25 and hybrid ranking at K = 3 and 6. Quality uses this same mean. Balanced weights quality at 75%, speed at 15% and cost at 10%. Speed and cost modes weight the chosen factor and quality equally. Time and cost scores use one minus the ratio to the largest measured value in the run. Local model costs are recorded as zero, so cost has no effect on their ranking. The recommended trial is selected initially. Choose any other trial to inspect or apply it instead. Check speed, estimated cost and individual answers before applying a recommendation. The prior row uses the first trial of the previous run with identical documents and labels. A drop in a question's reciprocal rank triggers a regression flag.

Expand a question to see an example of missed evidence and whether its rank, filter or similarity cutoff kept it out. The history chart compares the first trial of up to eight runs on the same documents and questions.

Saved experiments keep questions, settings, results and a document fingerprint. You can reload a run or export it. Old document versions are not archived. When the fingerprint changes, the UI warns you before you compare results.

## Answer modes and privacy

**Extractive** quotes the top passage. **Local model** uses Ollama. Both work offline with local files and downloaded models. Public web imports require network access.

With the host configuration, to enable **Groq**, set `GROQ_API_KEY` in the server's `.env`, recreate the app with `docker compose up -d --wait` and select Groq in the UI. Groq receives the question and selected text. Evaluation can send the generated answer and evidence for a second judgment. For another model, update `GROQ_MODEL`, `INPUT_PER_MILLION` and `OUTPUT_PER_MILLION` together. Check the [provider's model listings](https://console.groq.com/docs/models) for rates. Cost estimates use reported answer and review tokens. They exclude indexing, local retrieval steps and hardware costs.

Optional masking replaces likely phone numbers and email addresses in the answer prompt. The app also removes lines matching common embedded instructions. Both checks can miss things. Original text remains in the local index, documents and exported traces. Review sensitive sources before sharing exports or enabling remote generation.

## Storage and operations

Compose runs one FastAPI process on loopback. PostgreSQL with pgvector stores workspaces, parsed content, original PDFs, vectors and experiments on the `rag-data` volume. Keep that volume when stopping the app. The service caches up to eight indexes and scores them in memory so you can inspect every coordinate. Native development uses `.local/explorer.sqlite` unless you set `DATABASE_URL`.

Background imports and experiments share two workers, with one active job per workspace. An interrupted job may need to be submitted again. Published revisions survive restart. The server checks workspace ownership and revision before publishing changes. For a fresh copy of a collection held by an older in-memory release, import the original files into a new workspace before stopping the older service.

Use this as a local learning environment with trusted inputs. Local accounts use Argon2 and HTTP-only session cookies. The app includes request limits, structured request timing logs and a [health check](http://127.0.0.1:8792/health). Keep the service private. The job queue, rate counters and cache are local to one process.

## Development

Use Python 3.13, [uv](https://docs.astral.sh/uv/), Node 24 and pnpm 10. Vite proxies API requests to port 8010.

```sh
uv sync --frozen
pnpm install --frozen-lockfile
uv run uvicorn backend.main:app --port 8010 --reload
```

Run `pnpm dev` in a second terminal. To build and test with Google Chrome installed, run these commands from the project root.

```sh
uv run ruff check backend tests scripts
uv run pytest -q
pnpm build
CHROME_CHANNEL=chrome pnpm test:e2e
```

The browser suite serves the built UI on port 18791 with an isolated database and offline embeddings. Set `TEST_OLLAMA=1` for additional checks of live agent decisions and cancellation with a running local model. For bundled Chromium, use `pnpm exec playwright install chromium` and `pnpm test:e2e`.

### Reproduce a retrieval benchmark

With Chrome installed and the local app running on port 8792, run `node scripts/rerank.mjs`. It opens a new Chrome guest session, warms up the local models, then rotates between hybrid top 3, hybrid top 20 and the same 20 reranked to 3. It checks that the candidate IDs match. The second pass adds [32 synthetic distractors](../scripts/rerank-noise.md) to the five starter guides. The script stores the exported traces and `runs.json` in `.local/rerank/`. Set `TEST_CROSS_ENCODER=1` when running the browser suite to also test the native model and trace UI.

The eight starter questions use labeled evidence phrases. In the results, a first evidence rank of zero indicates a miss. The ninth, two-part question has no single rank and needs separate review of both facts. Input and output tokens count the answer model only. Timing includes local ranking and generation. Each setting runs once per question, so small differences in latency can be noise.

Run `node scripts/rerank.mjs --split` for the paired study. It combines the eight labels into four two-part questions. Each runs through plain top 3, plain top 20, reranking alone, splitting alone and both together. Only plain top 20 sends more than three passages. It also checks the original eight single questions with and without splitting on the reranked pipeline. The script repeats both tests with the distractors. Inspect `.local/split/runs.json` for the answers, evidence rank per part, split tokens, answer tokens and elapsed times. A label match records evidence retrieval only. Read the generated text separately to check correctness.

For a follow-up with more room per part, run `node scripts/rerank.mjs --split-8`. This compares plain hybrid retrieval with splitting plus reranking at the same eight-passage limit on the four pairs in both collections. Results go to `.local/split-8/`. This reuses the same questions, so treat any gains as exploratory.

The benchmark builds an independent index of the [sample documents](../backend/sample) and runs the [eight starter cases](../backend/evaluation.py). It compares cosine, BM25 and hybrid ranking without submitting questions to Groq.

```sh
uv run python -m scripts.benchmark
uv run python -m scripts.benchmark --strategy semantic --size 48 --overlap 8
uv run python -m scripts.benchmark --model local-tfidf --k 3
```

On the starter set with all-minilm, 64-word sections, 12-word overlap and five results per question, cosine ranked labeled evidence first on all eight questions. It retrieved 89.6% of the labeled chunks on average. With 64-word document-wide windows it retrieved 100%, but mean reciprocal rank dropped to 0.875. Repeat with your own reviewed questions before choosing a configuration.

### Compare the same questions at two corpus sizes

The scale study uses [Stanford's SQuAD 2.0 dataset](https://rajpurkar.github.io/SQuAD-explorer/) by Rajpurkar and colleagues, with text by Wikipedia contributors. The data is available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The preparation script samples and shuffles paragraphs, normalizes whitespace, prefixes article titles and pairs development questions. Keep this attribution and license with any redistributed adapted data.

Start Ollama with `all-minilm` and `qwen2.5:7b` installed. From the project root, prepare a local test server with its own database. Only the isolated process on port 18792 uses the larger indexing limits. Existing workspaces and the usual app limits stay unchanged.

```sh
mkdir -p .local/scale
curl -fL https://rajpurkar.github.io/SQuAD-explorer/dataset/dev-v2.0.json -o .local/scale/dev-v2.0.json
curl -fL https://rajpurkar.github.io/SQuAD-explorer/dataset/train-v2.0.json -o .local/scale/train-v2.0.json
pnpm build
uv run python -m scripts.scale
```

In a second terminal, run these commands with Google Chrome installed. The first two create separate guest sessions. Keep their local session files private.

```sh
node scripts/scale.mjs --load 120
node scripts/scale.mjs --load 10000
node scripts/scale.mjs
uv run python -m scripts.scale_report
```

Both collections contain the same 24 reference passages. The 120 passages form a subset of the 10,000. Each collection is uploaded as one text file with one paragraph per chunk so neither lane can select an article by filename. No questions or reference answers are added to the index. The Chrome runner uses **Run both** and **Export trace**, alternates collection order, excludes warmups and runs each pairing once at each setting.

The study uses 12 hand-selected pairs of independent factual questions. Each answer has a short agreed reference in a different paragraph. This is a custom retrieval study, not an official SQuAD score. The two pipelines share Ollama, so elapsed times include queueing. Traditional runs one hybrid search. The agent chooses up to three searches and can withhold its answer. Both get the same limit per search, with caching, reranking and split questions disabled. At one passage per search the traditional lane cannot retrieve both reference paragraphs.

Open `.local/scale/comparison.html` to inspect each pair, or use `summary.csv` and `results.csv` from the same folder. **Both passages** counts retrieval of both designated paragraphs across the lane's searches. **Both answers cited** requires each reference phrase to occur in an answer point citing its designated paragraph. Matching ignores case and punctuation and normalizes thousands separators and kilometer units. This strict check can miss valid paraphrases and alternate sources. Review the answers and citations alongside the scores. Empty answers count as abstentions. Token totals include all reported chat calls in each lane.

### When the first search supplies the next query

This Chrome experiment uses 12 fictional questions and 120 shuffled paragraphs. For example, the first document names the depot for a product. The second lists delivery times by depot. The question omits the depot name and the number of days. A second version changes the assignments while keeping the directory and questions fixed.

With Google Chrome installed and Ollama serving `all-minilm` and `qwen2.5:7b`, start a separate in-memory instance.

```sh
pnpm build
RAG_DB=:memory: DATABASE_URL='' EMBED_MODEL=all-minilm GROQ_API_KEY='' CHAT_MODEL=qwen2.5:7b OLLAMA_URL=http://127.0.0.1:11434 uv run uvicorn backend.main:app --port 18793 --host 127.0.0.1
```

In another terminal, run the following commands from the repository root.

```sh
node scripts/dependency.mjs
node scripts/dependency.mjs --one-hit
uv run python -m scripts.dependency_report
```

The first command tests two and four hits per search on the original data, then two on the changed data. Use `--changed-only` to repeat that last batch. The second command tests one hit per search on the original data. Each setting runs once per question after a warmup. Both lanes share Ollama, so times include queueing. The baseline uses hybrid retrieval and the agent chooses its searches. Caching, reranking and question splitting are off.

Compare traditional k=4 with agentic k=2 for a maximum of four passages each, or traditional k=2 with agentic k=1 for two. Repeated passages count against that limit. These comparisons match the retrieval budget only. The agent can use more model calls and tokens.

Inspect `.local/dependency/summary.csv` and `comparison.csv` alongside the exported traces. **Found via clue** requires that the first search found the assignment alone out of the two target records, the follow-up added the newly discovered name and the second search found its directory entry. **Complete** requires both expected facts with their corresponding citations and no unrelated citations. The scorer checks names and numbers, so review the wording for contradictions. Errors count as unsuccessful answers and are listed separately from abstentions. Token counts for errors may be incomplete.

## Code guide

| Area | Where to start |
| --- | --- |
| File and web imports | [ingest.py](../backend/ingest.py), [pdf.py](../backend/pdf.py), [webpages.py](../backend/webpages.py) |
| Persistence and jobs | [storage.py](../backend/storage.py), [jobs.py](../backend/jobs.py), [main.py](../backend/main.py) |
| Embeddings and search | [index.py](../backend/index.py), [retrieval.py](../backend/retrieval.py) |
| Live RAG comparison | [Compare.tsx](../src/Compare.tsx), [agent.py](../backend/agent.py) |
| Workbench | [Workbench.tsx](../src/Workbench.tsx), [knowledge.py](../backend/knowledge.py) |
| Reading and table extraction | [Reading.tsx](../src/Reading.tsx), [tables.py](../backend/tables.py) |
| Local document chat | [Ask.tsx](../src/Ask.tsx), [assistant.py](../backend/assistant.py) |
| Answers and experiments | [generation.py](../backend/generation.py), [evaluation.py](../backend/evaluation.py), [lab.py](../backend/lab.py) |
| Interactive views | [main.tsx](../src/main.tsx), [Guide.tsx](../src/Guide.tsx), [Map.tsx](../src/Map.tsx), [Tools.tsx](../src/Tools.tsx), [Lab.tsx](../src/Lab.tsx) |
