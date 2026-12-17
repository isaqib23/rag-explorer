<div align="center">
  <img src="public/logo.svg" width="68" alt="">
  <h1>RAG Explorer</h1>
  <p><strong>An open-source, interactive playground to understand, visualize and benchmark Traditional and Agentic RAG.</strong></p>
  <p>
    <a href="#quick-start">Quick start</a> ·
    <a href="#try-an-experiment">First experiment</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="benchmarks/README.md">Benchmarks</a> ·
    <a href="docs/guide.md">User guide</a> ·
    <a href="LICENSE">MIT</a>
  </p>
</div>

I built RAG Explorer as a personal learning and research project to understand how retrieval-augmented generation works. Run both pipelines side by side. See which passages reached the model, what triggered a second search and where an answer fell short.

**What happens when the model has the right evidence and still refuses to answer?** In a test of 12 synthetic questions, the agent found both required records for seven questions but answered only two completely. After I revised the evidence checks, it answered all seven with both citations. [Explore the before-and-after traces](benchmarks/README.md).

![Chrome showing the starter collection, five pipeline stages, a 3D vector projection, and ranked passages for a question about hallucinations](docs/playground-1440.png)

## Quick start

From the repository root on macOS, Linux or WSL with Docker and Compose v2 or newer, run one command.

```sh
./start.sh
```

Open **[RAG Explorer](http://127.0.0.1:8792)** when the launcher prints the address. The first launch downloads the images, embedding model, local chat model and reranker. Allow several gigabytes of disk space and time for downloads. No account, cloud key or host Ollama installation is required.

| Task | Command |
| --- | --- |
| Start again or rebuild after updating | `./start.sh` |
| Use another port | `RAG_PORT=8793 ./start.sh` |
| See recent service logs | `./start.sh logs` |
| Stop while keeping data and models | `./start.sh stop` |

The launcher uses a dedicated Compose project, PostgreSQL volume, Ollama volume and a generated password in `.local/docker.env`. Keep that file with your data. It binds the app to loopback and disables Groq. Use a trusted machine. [Review storage and privacy](SECURITY.md) before importing sensitive files.

Already running Ollama, using Kiri with a host model, or reproducing the 7B experiments? Follow the [host setup](docs/guide.md#use-ollama-on-the-host). It uses a separate database. The standalone quick start uses **Qwen 2.5 1.5B** and **all-minilm**. Smaller models can give incomplete answers or decline a question even when relevant passages are present.

## Try an experiment

The starter workspace has five guides and eight labeled questions. You can run this experiment without uploading anything.

1. Open [Compare RAG](http://127.0.0.1:8792/#compare). Choose **Try a two-part question with one hit per search** and click **Run both**.
2. Look at the first search on each side. Did it retrieve evidence for both parts? For a second search, check what the agent changed in its query.
3. Set **Hits per search** to **3**. Run both again. Compare answer coverage, citations, tokens and elapsed time. Use **Export trace** to keep the steps.

### When the second search needs the first answer

Which depot ships the Marigold product line, and how long does delivery take? The first record names Bristol. The next search can now ask about Bristol and find the four-day delivery time. This screenshot shows a synthetic 7B benchmark with **two hits per search** on each side.

![Chrome comparison with a single search finding the Bristol depot and an agent follow-up finding the four-day delivery time](docs/linked-lookup.png)

The table below compares a **maximum of four passages in total** per pipeline, across 12 synthetic questions. The agent could take two searches. Both lanes shared the same local model, so timing includes queueing.

| Pipeline | Found both records | Complete cited answers | Median elapsed |
| --- | ---: | ---: | ---: |
| Traditional, one search × 4 | 1/12 | 1/12 | 1.89 s |
| Agent, up to two searches × 2, original verifier | 7/12 | 2/12 | 4.07 s |
| Agent, up to two searches × 2, revised verifier | 7/12 | 7/12 | 4.36 s |

Wider retrieval had a surprising result. At four hits per search, the revised agent retrieved both records for **11/12** questions but answered only **4/12** completely. These are single runs on a small fixture. [Read the methods, failures, raw scores and reproduction commands](benchmarks/README.md).

### What if the first fact is already in a table?

When a question contains a unique key, try **Include table lookup** in Compare RAG. It reads a CSV row, then searches the other documents for the linked value. With clean, exact keys this answered all 12 synthetic questions, including after the assignments changed. [See the three-way comparison and where the agent got stuck](benchmarks/README.md#table-first-search).

## Explore the workspace

| Start here | What you can inspect |
| --- | --- |
| [Ask Documents](docs/guide.md#ask-your-documents) | Ask follow-ups, open source passages and PDF pages, compare two documents or save a chat. |
| [Knowledge base](docs/guide.md#bring-your-own-sources) | Import PDFs, Office files, text, tables, SQLite data and web pages. Check OCR and chunk boundaries. |
| [Playground](docs/guide.md#five-minutes-in-the-playground) | Change chunk size and overlap. Compare cosine, BM25, hybrid search, query splitting and cross-encoder reranking. |
| [Compare RAG](docs/guide.md#compare-traditional-and-agentic-rag) | Inspect live tool choices, repeated-search guards, retrieval cache hits, timeouts and verification steps. |
| [Evaluation](docs/guide.md#evaluate-an-experiment) | Test labeled questions. Compare hit rate, MRR, precision, recall and faithfulness across saved experiments. |
| [Workbench](docs/guide.md#workbench) | Trace shared concepts, replay pipelines and compare two installed models. |

| Inspect relationships | Measure retrieval |
| --- | --- |
| [![Knowledge graph showing concepts linked by shared source passages](docs/knowledge-graph.png)](docs/knowledge-graph.png) | [![Evaluation results showing the effect of different chunk settings](docs/evaluation.png)](docs/evaluation.png) |

<details>
<summary>What does an unanswered question look like?</summary>

The smaller Docker model declined this starter question in one run. The interface still exposes the closest matches so you can inspect them and decide whether to adjust the search.

![Ask Documents showing an unconfirmed answer and three source passages](docs/abstention.png)
</details>

## Architecture

The React interface streams comparison events from FastAPI. PostgreSQL persists documents, vectors and experiments. NumPy ranks the active workspace in memory, so you can inspect individual scores. Native development can use SQLite.

```mermaid
flowchart TB
    Browser["React + Vite"] <-->|"Requests and live traces"| API["FastAPI"]
    API --> Intake["Parse, OCR and chunk"]
    API --> Search["Search and rerank"]
    API --> Answer["Generate and verify"]
    Intake --> Embed["Ollama embeddings"]
    Embed --> DB[("PostgreSQL + pgvector")]
    Search <-->|"Rank in memory"| Index["NumPy and BM25"]
    DB --> Index
    Answer <--> Chat["Ollama chat"]
    Answer -.->|"Optional"| Groq["Groq"]
    classDef app fill:#eeeaff,stroke:#7553eb,color:#291269
    classDef local fill:#e4faf4,stroke:#20a287,color:#10554b
    class Browser,API app
    class Embed,Chat,DB,Index local
```

### What changes between the two pipelines?

```mermaid
flowchart TB
    Q["Same question and workspace"] --> T["Traditional RAG"]
    Q --> A["Agentic RAG"]
    T --> S["Search once"]
    S --> D["Draft from the top passages"]
    D --> O["Show result and citations"]
    A --> P["Choose tool and query"]
    P --> R["Retrieve and review evidence"]
    R -->|Enough evidence| V["Verify claims and links"]
    R -->|Missing facts| B{"New search?"}
    V -->|Failed check| B
    B -->|Within budget| P
    B -->|No| W["Explain the gap"]
    V -->|Supported| C["Return cited answer"]
    classDef simple fill:#e8f1ff,stroke:#377ee7,color:#123b79
    classDef agent fill:#eeeaff,stroke:#7553eb,color:#291269
    classDef stop fill:#fff2dc,stroke:#c37c21,color:#743900
    class T,S,D,O simple
    class A,P,R,V,C agent
    class B,W stop
```

The optional third lane splits a question, searches each part and escalates weak matches to the agent. [Read the retrieval details](docs/guide.md#how-retrieval-works) or [find the implementation](docs/guide.md#code-guide).

## Develop and contribute

[Development setup](docs/guide.md#development) · [Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Security and history audit](SECURITY.md)

Project code is available under the [MIT license](LICENSE). Downloaded models and third-party datasets retain their own licenses. The [benchmark notes](benchmarks/README.md) include dataset attribution.
