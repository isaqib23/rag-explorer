# RAG Explorer

Follow a question from source text to a cited answer. Inspect the chunk boundaries, compare three retrieval methods, and see exactly how each embedding coordinate contributes to a cosine score.

![RAG Explorer playground showing a question, five pipeline stages, the vector map, ranked passages and a cited answer](docs/playground-1440.png)

## Run locally

With Docker Compose, the starter collection works without credentials. For semantic search, start [Ollama](https://ollama.com/download) on the host and pull [all-minilm](https://ollama.com/library/all-minilm) before starting the app.

```sh
ollama pull all-minilm
docker compose up --build -d --wait
```

Open [RAG Explorer](http://127.0.0.1:8791) or [the interactive API](http://127.0.0.1:8791/docs). On Kiri, use `docker --context kiri compose up --build -d --wait`. Compose reaches host Ollama at `host.docker.internal:11434`. Override `DOCKER_OLLAMA_URL` for another setup or `RAG_PORT` to change the browser port.

If Ollama is unavailable at startup, the **Embedding** step shows **TF-IDF**, a local lexical baseline. To use it explicitly, run `EMBED_MODEL=local-tfidf docker compose up --build -d`. Once Ollama is available, select a model in **Pipeline settings** to rebuild the index. You can also try [EmbeddingGemma](https://ollama.com/library/embeddinggemma) with `ollama pull embeddinggemma`.

**Storage** — The single FastAPI process holds one shared collection in RAM. Restarting it restores the five sample documents. All tabs see the same index. A rebuild clears run history in the current tab and invalidates stale index revisions in other tabs. Keep the service on loopback and use trusted files.

## Try a five-minute experiment

1. Start with **How does RAG reduce hallucinations?** Hover over the ranked passages and watch the matching points light up.
2. Click **Retrieval** to compare cosine, BM25 and hybrid rankings for the same query. Open a chunk to see its text, source, word range, query vector, passage vector and coordinate products.
3. Change **By source** to **PCA 2D**. The first view groups points by file and arranges retrieved passages around the question in rank order. PCA projects the vectors into a shared plane. Both views are illustrative. Ranking always uses full-dimensional vectors or lexical scores.
4. Open **Generation** to inspect the context, the Groq prompt when enabled, and stage timings. Export the trace to JSON. Click an answer citation to reopen the supporting chunk.
5. In **Evaluation**, run the sample questions, switch methods and run again. Compare the last two results and expand a question to find missing evidence.
6. Change the chunking strategy to **Sliding window**, set size to 48 words and overlap to 8, then repeat. In **Knowledge base**, open a later chunk to see its shared words highlighted.

## Bring your own data

Use **Knowledge base** to drop multiple files. Selecting **Replace collection** removes the starter material after the entire new batch parses and indexes successfully.

| Input | Section boundaries |
| --- | --- |
| PDF | PyPDF2 extracts selectable text. Pages without a text layer use local Poppler and Tesseract OCR. Look for the OCR label in the chunk inspector. |
| UTF-8 TXT or Markdown | Blank lines separate paragraphs. |
| CSV | A row with its column names. |
| JSON or JSONL | Each array item, single document or JSON line. |
| SQLite snapshot (.db, .sqlite, .sqlite3) | Each regular table row, excluding binary columns. Upload a self-contained snapshot with changes checkpointed. |

The default splitter keeps these boundaries and applies overlapping windows inside long sections. Document-wide mode concatenates sections first. Chunk size uses whitespace-delimited words. The stride is size minus overlap. When a passage exceeds the model token limit, the encoder splits it into smaller pieces, averages their vectors by character count and normalizes the result. This keeps the entire passage and its citation intact.

The Compose image includes English and Arabic OCR. For native development, install Poppler (pdftoppm) and Tesseract with the required language data. Set OCR_LANG to select languages, for example `eng+ara`. Native OCR defaults to English. Verify scanned text against the page before relying on it. A renamed Apple metadata file has no PDF pages and requires a fresh export of the original.

Limits are 10 MiB per file, 40 files, 2 million extracted characters, 3,000 chunks and 8,000 characters per chunk. No live database credentials or arbitrary SQL are needed. The UI numbers chunks from 1. JSON IDs and offsets start at 0, with exclusive end offsets.

## Enable Groq

The default answer quotes the highest-ranked passage verbatim. To generate an answer across multiple passages, copy `.env.example` to `.env`, set `GROQ_API_KEY` on the server and recreate the service with `docker compose up -d`. Choose **Groq** in the answer mode selector. The default is [openai/gpt-oss-20b on Groq](https://console.groq.com/docs/model/openai/gpt-oss-20b). Override `GROQ_MODEL` for another compatible chat model.

Groq receives the question and selected text when you run a Groq query. Groq evaluation also submits answers and evidence for a separate claim check, up to two calls per case. Keep keys out of frontend code. Downloaded traces contain source text. Local extraction works without Groq.

## What the scores mean

- **Cosine** uses an exact NumPy matrix-vector product after L2 normalization. The default Ollama model returned 384 coordinates in the sample run. TF-IDF uses 2,048 hashed features.
- **BM25** weights exact terms using document frequency and length normalization, with k₁ = 1.5 and b = 0.75.
- **Hybrid** uses reciprocal rank fusion. Each positive signal contributes 1 / (60 + rank). Ties share a rank. All methods retain only positive matches and break final ties in collection order.

### Golden questions

The JSON editor accepts up to 50 cases. Supply one or more exact evidence phrases per question. Matching ignores case. Every chunk containing any labeled phrase is considered relevant. The evaluator reports missing labels before making model calls.

```json
[
  {
    "question": "How is cosine similarity calculated?",
    "evidence": ["cosine similarity measures", "cosine similarity equals"]
  }
]
```

| Metric | Per-question calculation |
| --- | --- |
| Hit rate @ K | 1 if any relevant result appears in the first K slots, otherwise 0 |
| MRR @ K | Reciprocal of the first relevant position, or 0 on a miss |
| Precision @ K | Number of relevant results divided by K, including empty slots |
| Recall @ K | Number of relevant results divided by the number of labeled chunks |
| Faithfulness | Fraction of factual claims judged supported by Groq. In extractive mode the check only verifies an exact quote. |

Scores are averaged across questions. Faithfulness excludes cases without an answer or judgeable claims. A verbatim quote can be irrelevant or factually wrong. The local quote check is a sanity check, and a model judgment is an estimate.

### Reproduce the starter benchmark

The following run used the eight [sample questions](backend/evaluation.py), [five Markdown guides](backend/sample), all-minilm, 64-word sections with 12-word overlap and K = 5. It indexed 120 chunks.

| Retrieval | Hit rate | MRR | Precision | Recall |
| --- | ---: | ---: | ---: | ---: |
| Cosine | 100% | 1.000 | 27.5% | 89.6% |
| BM25 | 100% | 0.754 | 30.0% | 93.8% |
| Hybrid | 100% | 0.875 | 30.0% | 93.8% |

Cosine placed labeled evidence first for every question. BM25 and hybrid recovered more of the labeled evidence across the top five. The dataset is small and intentionally tied to this collection. Changing chunk boundaries can merge matching passages and change the recall denominator. Test with representative questions and manually reviewed evidence before drawing conclusions.

With [uv](https://docs.astral.sh/uv/) and Ollama running locally, compare settings without touching the browser's index or calling Groq.

```sh
uv sync --frozen
uv run python -m scripts.benchmark
uv run python -m scripts.benchmark --strategy window --size 48 --overlap 8
uv run python -m scripts.benchmark --model local-tfidf --k 3
```

## Development

Use Python 3.13, Node 24 and pnpm 10. The Vite server proxies API requests to port 8010.

```sh
uv sync --frozen
pnpm install --frozen-lockfile
uv run uvicorn backend.main:app --port 8010 --reload
```

In another terminal run `pnpm dev`. For the production bundle and tests, run the following from the project root.

```sh
uv run ruff check backend tests scripts
uv run pytest -q
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

The browser suite starts an isolated API on port 18791, serves the built UI and uses offline embeddings. To use an existing Chrome installation, skip the Chromium download and run `CHROME_CHANNEL=chrome pnpm test:e2e`.

## Code guide

| Module | Responsibility |
| --- | --- |
| [ingest.py](backend/ingest.py) | File parsing, section metadata and word windows |
| [index.py](backend/index.py) | Batched Ollama calls, lexical baseline, projection and ranking |
| [generation.py](backend/generation.py) | Answer context, Groq integration and claim checks |
| [evaluation.py](backend/evaluation.py) | Golden examples, relevance matching and metrics |
| [main.py](backend/main.py) | FastAPI endpoints, atomic index replacement and the production UI |
| [Map.tsx](src/Map.tsx) | Interactive source and PCA views |
| [Tools.tsx](src/Tools.tsx) | Retrieval comparison, vector inspector, ingestion, history and evaluation |
