import { useEffect, useState, type ReactNode, useRef } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Download,
  FileText,
  Play,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  api,
  color,
  download,
  methods,
  modelName,
  number,
  time,
  type Index,
  type Config,
  type Options,
  type Run,
  type Metric,
  type Report,
} from "./core";

export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-body">
        <div className="row">
          <h2>{title}</h2>
          <button className="icon ml" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function OptionsForm({
  opts,
  set,
  idx,
}: {
  opts: Options;
  set: (o: Options) => void;
  idx: Index;
}) {
  return (
    <>
      <div className="form-grid">
        <label>
          Retrieval method
          <select
            value={opts.method}
            onChange={(e) =>
              set({ ...opts, method: e.target.value as Options["method"] })
            }
          >
            {Object.entries(methods).map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Top K
          <select
            value={opts.k}
            onChange={(e) => set({ ...opts, k: +e.target.value })}
          >
            {Array.from({ length: 20 }, (_, i) => (
              <option key={i + 1}>{i + 1}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Answer mode
        <select
          value={opts.groq ? "groq" : "extract"}
          onChange={(e) => set({ ...opts, groq: e.target.value === "groq" })}
        >
          <option value="extract">Extractive · local</option>
          <option disabled={!idx.groq} value="groq">
            Groq · {idx.groq ?? "API key required"}
          </option>
        </select>
      </label>
      <small>
        {opts.groq
          ? "Questions and retrieved passages will be sent to Groq."
          : "Quotes the highest-ranked passage. " +
            (idx.groq
              ? ""
              : "To enable Groq, set GROQ_API_KEY in .env and restart the API.")}
      </small>
    </>
  );
}

export function Settings({
  idx,
  opts,
  apply,
  busy,
}: {
  idx: Index;
  opts: Options;
  apply: (config: Config, opts: Options) => void;
  busy: boolean;
}) {
  const [c, config] = useState(idx.config);
  const [o, set] = useState(opts);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        apply(c, o);
      }}
    >
      <label>
        Chunking strategy
        <select
          value={c.strategy}
          onChange={(e) => config({ ...c, strategy: e.target.value })}
        >
          <option value="sections">Preserve sections, pages and rows</option>
          <option value="window">Sliding window across each document</option>
        </select>
      </label>
      <div className="form-grid">
        <label>
          Chunk size (words)
          <input
            type="number"
            min="8"
            max="256"
            required
            value={c.size || ""}
            onChange={(e) => config({ ...c, size: +e.target.value })}
          />
        </label>
        <label>
          Overlap (words)
          <input
            type="number"
            min="0"
            max={c.size - 1}
            required
            value={c.overlap}
            onChange={(e) => config({ ...c, overlap: +e.target.value })}
          />
        </label>
      </div>
      <small>
        {c.strategy === "sections"
          ? "Short sections stay intact. Overlap only applies within long sections."
          : "Each full window advances " + (c.size - c.overlap) + " words."}
      </small>
      <label>
        Embedding model
        <select
          value={c.model}
          onChange={(e) => config({ ...c, model: e.target.value })}
        >
          <option value="all-minilm">all-minilm · Ollama</option>
          <option value="embeddinggemma">embeddinggemma · Ollama</option>
          <option value="local-tfidf">TF-IDF · offline lexical baseline</option>
        </select>
      </label>
      {c.model !== "local-tfidf" && (
        <small>
          Install locally with <code>ollama pull {c.model}</code>
        </small>
      )}
      <OptionsForm opts={o} set={set} idx={idx} />
      <button className="primary" disabled={busy}>
        <Check />
        {busy ? "Applying…" : "Apply settings"}
      </button>
    </form>
  );
}

export function Inspector({
  idx,
  id,
  run,
}: {
  idx: Index;
  id: number;
  run: Run | null;
}) {
  const c = idx.chunks[id];
  const [vector, show] = useState<number[]>([]);
  const [error, fail] = useState("");
  useEffect(() => {
    api<number[]>("vector/" + id, idx.revision)
      .then(show)
      .catch((e) => fail(e.message));
  }, [id, idx]);
  return (
    <div className="stack">
      <div className="row">
        <FileText style={{ color: color(idx, c.source) }} />
        {c.source}
      </div>
      <small>
        {c.location} · Words {c.start + 1}–{c.end} · {c.end - c.start} words
      </small>
      <p className="passage">
        {c.start > 0 && idx.config.overlap > 0 ? (
          <>
            <mark>
              {c.text.split(" ").slice(0, idx.config.overlap).join(" ")}
            </mark>{" "}
            {c.text.split(" ").slice(idx.config.overlap).join(" ")}
          </>
        ) : (
          c.text
        )}
      </p>
      {c.start > 0 && idx.config.overlap > 0 && (
        <small>
          The highlighted {idx.config.overlap} words also appear at the end of
          the previous chunk.
        </small>
      )}
      {run && (
        <>
          <h3>Ranking signals</h3>
          {!!vector.length && (
            <div className="heat">
              <span>Question</span>
              <Strip values={run.vector} />
              <span>Chunk</span>
              <Strip values={vector} />
              <span>Product</span>
              <Strip values={vector.map((n, i) => n * run.vector[i])} />
            </div>
          )}
          <small>
            Violet marks positive values and orange marks negative ones. Each
            row scales to its largest absolute value.
          </small>
          <div className="row wrap">
            <span>Cosine {run.cosine[id].toFixed(4)}</span>
            <span>BM25 {run.bm25[id].toFixed(4)}</span>
            <span>
              {run.hits.includes(id)
                ? "Rank " + (run.hits.indexOf(id) + 1)
                : "Outside top K"}
            </span>
          </div>
          <small>
            Cosine is the sum of the coordinate products of these two unit
            vectors. BM25 scores keyword matches separately.
          </small>
        </>
      )}
      {error || (
        <details open>
          <summary>Vector values · {idx.dimensions} dimensions</summary>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Dim</th>
                  <th>Chunk</th>
                  {run && (
                    <>
                      <th>Query</th>
                      <th>Product</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {vector.map((v, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{v.toFixed(5)}</td>
                    {run && (
                      <>
                        <td>{run.vector[i].toFixed(5)}</td>
                        <td>{(v * run.vector[i]).toFixed(6)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <button
        className="secondary"
        onClick={() =>
          download("chunk-" + number(id), {
            ...c,
            vector,
            model: idx.config.model,
          })
        }
      >
        <Download />
        Export chunk
      </button>
    </div>
  );
}

type Mutate = (path: string, method: string, data?: FormData) => void;
export function Library({
  idx,
  mutate,
  open,
  busy,
}: {
  idx: Index;
  mutate: Mutate;
  open: (id: number) => void;
  busy: boolean;
}) {
  const [filter, choose] = useState("");
  const [search, change] = useState("");
  const [replace, set] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  function add(files: FileList | null) {
    if (!files?.length || busy) return;
    if (
      replace &&
      !confirm("Replace the current collection and reset its run history?")
    )
      return;
    const data = new FormData();
    for (const f of files) data.append("files", f);
    mutate("documents?replace=" + replace, "POST", data);
  }
  const chunks = idx.chunks.filter(
    (c) =>
      (!filter || c.source === filter) &&
      c.text.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <div className="library">
      <div className="stack">
        <section className="card pad stack">
          <h2>Import documents</h2>
          <button
            className="drop"
            disabled={busy}
            onClick={() => file.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              add(e.dataTransfer.files);
            }}
          >
            <UploadCloud />
            Drop files or click to browse
            <small>PDF, TXT, MD, CSV, JSON, JSONL, SQLite · 10 MiB each</small>
          </button>
          <input
            hidden
            type="file"
            ref={file}
            accept=".md,.txt,.csv,.json,.jsonl,.db,.sqlite,.sqlite3,.pdf"
            multiple
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
          <label className="row">
            <input
              type="checkbox"
              checked={replace}
              onChange={(e) => set(e.target.checked)}
            />
            Replace collection on import
          </label>
          <small>
            Scanned PDF pages use local OCR and may take longer. Files stay in
            this server’s memory until removed or restarted. Use trusted files
            only.
          </small>
        </section>
        <section className="card pad stack">
          <h2>Documents · {idx.sources.length}</h2>
          {idx.sources.map((s) => (
            <div key={s} className="row">
              <button
                className="link doc"
                onClick={() => choose(filter === s ? "" : s)}
              >
                <FileText style={{ color: color(idx, s) }} />
                {s}
              </button>
              <button
                className="icon ml"
                disabled={busy}
                aria-label={"Remove " + s}
                onClick={() => {
                  if (confirm("Remove " + s + " and rebuild the index?"))
                    mutate("documents?name=" + encodeURIComponent(s), "DELETE");
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <button
            className="secondary"
            disabled={busy}
            onClick={() => {
              if (confirm("Replace all documents with the starter collection?"))
                mutate("sample", "POST");
            }}
          >
            Restore sample collection
          </button>
        </section>
      </div>
      <section className="card pad stack">
        <div className="row">
          <h2>Chunks · {chunks.length}</h2>
          <small className="ml">
            {modelName(idx.config.model)} · {idx.dimensions}D
          </small>
        </div>
        <div className="form-grid">
          <input
            placeholder="Search chunks"
            aria-label="Search chunks"
            value={search}
            onChange={(e) => change(e.target.value)}
          />
          <select
            aria-label="Filter source"
            value={filter}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All documents</option>
            {idx.sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="scroll">
          {chunks.map((c) => (
            <button key={c.id} className="list-item" onClick={() => open(c.id)}>
              <b>
                <i style={{ background: color(idx, c.source) }} />#
                {number(c.id)} · {c.source}
              </b>
              <small>
                {c.location} · {c.end - c.start} words
              </small>
              <p>{c.text}</p>
            </button>
          ))}
          {!chunks.length && <small>No matching chunks</small>}
        </div>
      </section>
    </div>
  );
}

const labels = {
  hit: "Hit rate",
  mrr: "MRR",
  precision: "Precision",
  recall: "Recall",
  faithfulness: "Faithfulness",
};
const keys = Object.keys(labels) as Metric[];
function display(k: Metric, n: number | null) {
  return n === null
    ? "—"
    : k === "mrr"
      ? n.toFixed(3)
      : (n * 100).toFixed(1) + "%";
}
type Result = { report: Report; opts: Options; cases: unknown };
export function Evaluate({
  idx,
  opts,
  open,
}: {
  idx: Index;
  opts: Options;
  open: (id: number) => void;
}) {
  const [o, set] = useState(opts);
  const [text, edit] = useState(JSON.stringify(idx.golden, null, 2));
  const [results, save] = useState<Result[]>([]);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [latest, prev] = results;
  async function test() {
    wait(true);
    fail("");
    try {
      const cases = JSON.parse(text);
      if (
        o.groq &&
        !confirm(
          "Send these questions, retrieved passages and answers to Groq for generation and judging? This can use up to two API calls per question.",
        )
      )
        return;
      const report = await api<Report>("evaluate", idx.revision, "POST", {
        ...o,
        cases,
      });
      save([{ report, opts: o, cases }, ...results.slice(0, 1)]);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="library">
      <div className="card pad stack">
        <h2>Golden dataset</h2>
        <small>
          Each question needs one or more exact evidence phrases. All chunks
          containing a phrase count as relevant. Edit the sample JSON for your
          own documents.
        </small>
        <textarea
          aria-label="Golden dataset JSON"
          value={text}
          onChange={(e) => edit(e.target.value)}
        />
        <button
          className="link"
          onClick={() => edit(JSON.stringify(idx.golden, null, 2))}
        >
          Load sample questions
        </button>
        <OptionsForm opts={o} set={set} idx={idx} />
        <button
          className="primary"
          onClick={test}
          disabled={busy || !idx.chunks.length}
        >
          <Play />
          {busy ? "Evaluating…" : "Run evaluation"}
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="stack">
        {!latest ? (
          <section className="card pad stack">
            <h2>Measure retrieval and grounding</h2>
            <p>
              Run the dataset, then switch search methods to compare scores on
              the same questions.
            </p>
            {[
              "Hit rate counts questions with a relevant result.",
              "MRR rewards finding the first relevant result early.",
              "Precision measures relevant results per requested slot.",
              "Recall measures coverage of all labeled chunks.",
              "Faithfulness checks claims against the context using Groq. Local mode only verifies exact quotes.",
            ].map((t) => (
              <div className="row" key={t}>
                <ArrowRight />
                {t}
              </div>
            ))}
          </section>
        ) : (
          <>
            <section className="card pad stack">
              <div className="row">
                <h2>Results · {latest.report.rows.length} questions</h2>
                <button
                  aria-label="Export results"
                  className="icon ml"
                  onClick={() =>
                    download("evaluation", { ...latest, config: idx.config })
                  }
                >
                  <Download />
                </button>
              </div>
              <div className="overflow">
                <table>
                  <thead>
                    <tr>
                      <th>Method</th>
                      {keys.map((k) => (
                        <th key={k}>{labels[k]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      latest,
                      ...(prev &&
                      JSON.stringify(prev.cases) ===
                        JSON.stringify(latest.cases)
                        ? [prev]
                        : []),
                    ].map((r, i) => (
                      <tr key={i}>
                        <td>
                          {r.opts.method} @{r.opts.k} ·{" "}
                          {r.opts.groq ? "Groq" : "quote"} {i ? "(prior)" : ""}
                        </td>
                        {keys.map((k) => (
                          <td key={k}>{display(k, r.report.scores[k])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <small>
                Groq estimates claim support. Local faithfulness is only an
                exact-quote check. Unanswered cases are excluded from that
                metric.
              </small>
            </section>
            <section className="card pad stack">
              <h2>Question breakdown</h2>
              {latest.report.rows.map((r, i) => (
                <details key={i}>
                  <summary>
                    {r.question} · MRR {r.scores.mrr?.toFixed(2)}
                  </summary>
                  <p>{r.answer}</p>
                  <small>
                    Relevant chunks{" "}
                    {r.relevant.map((id) => "#" + number(id)).join(", ")}
                  </small>
                  <div className="row wrap">
                    {r.hits.map((id) => (
                      <button
                        className="link"
                        onClick={() => open(id)}
                        key={id}
                      >
                        {r.relevant.includes(id) && <Check />}#{number(id)}
                      </button>
                    ))}
                  </div>
                </details>
              ))}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

export function History({
  runs,
  restore,
}: {
  runs: Run[];
  restore: (r: Run) => void;
}) {
  return (
    <section className="card pad stack">
      <h2>Recent runs</h2>
      <small>
        Up to 20 queries from this tab. Rebuilding the index clears this list.
      </small>
      {runs.map((r, i) => (
        <button className="list-item row" key={i} onClick={() => restore(r)}>
          <b>{r.request.question}</b>
          <small>
            {methods[r.request.method]} · Top {r.request.k} ·{" "}
            {r.request.groq ? "Groq" : "Extractive"} ·{" "}
            {time(r.retrieval_ms + r.generation_ms)}
          </small>
          <ChevronRight className="ml" />
        </button>
      ))}
      {!runs.length && <p>No queries yet. Run a question in the playground.</p>}
    </section>
  );
}

function Strip({ values }: { values: number[] }) {
  const max = Math.max(1e-10, ...values.map(Math.abs));
  return (
    <svg
      viewBox={`0 0 ${values.length} 20`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {values.map((v, i) => (
        <rect
          key={i}
          x={i}
          y="0"
          width="1"
          height="20"
          fill={v > 0 ? "#5932f7" : "#ef7313"}
          opacity={Math.sqrt(Math.abs(v) / max)}
        >
          <title>
            #{i + 1} · {v.toFixed(6)}
          </title>
        </rect>
      ))}
    </svg>
  );
}

export function Comparison({
  idx,
  run,
  open,
}: {
  idx: Index;
  run: Run;
  open: (id: number) => void;
}) {
  const keys = Object.keys(methods) as Options["method"][];
  const [selected, set] = useState<number | null>(null);
  const ranks = Math.max(...keys.map((k) => run.rankings[k].length));
  return (
    <>
      <p>{run.request.question}</p>
      <small>
        Each column ranks the same collection. Hover over a chunk to find it
        across methods. Click to inspect its scores.
      </small>
      <div className="table-scroll">
        <table className="compare">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Cosine</th>
              <th>BM25</th>
              <th>Hybrid</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: ranks }, (_, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                {keys.map((k) => {
                  const id = run.rankings[k][i];
                  return (
                    <td key={k}>
                      {id === undefined ? (
                        "—"
                      ) : (
                        <button
                          className={selected === id ? "match" : ""}
                          title={idx.chunks[id].source}
                          onFocus={() => set(id)}
                          onBlur={() => set(null)}
                          onMouseEnter={() => set(id)}
                          onMouseLeave={() => set(null)}
                          onClick={() => open(id)}
                        >
                          <b>
                            <i
                              style={{
                                background: color(idx, idx.chunks[id].source),
                              }}
                            />{" "}
                            #{number(id)}
                          </b>
                          <small>
                            {run[k][id].toFixed(k === "hybrid" ? 4 : 3)}
                          </small>
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {ranks > 0 && (
        <p className="passage" style={{ height: 100 }}>
          {
            idx.chunks[
              selected ?? run.hits[0] ?? Object.values(run.rankings).flat()[0]
            ].text
          }
        </p>
      )}
    </>
  );
}
