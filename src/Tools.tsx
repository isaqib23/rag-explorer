import { useId, useEffect, useState, type ReactNode, useRef } from "react";
import {
  Globe,
  Check,
  ChevronRight,
  Download,
  FileText,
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
} from "./core";

import { Hint, Advanced, PDFPage } from "./Guide";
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
  const uid = useId();
  return (
    <>
      <div className="form-grid">
        <div className="field">
          <div>
            <label htmlFor={uid + "Retrievalmethod"}>Retrieval method</label>{" "}
            <Hint text="Cosine finds similar meanings. BM25 looks for exact terms. Hybrid combines both." />
          </div>
          <select
            id={uid + "Retrievalmethod"}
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
        </div>
        <div className="field">
          <div>
            <label htmlFor={uid + "TopK"}>Top K</label>{" "}
            <Hint text="How many passages to show the answer model. Start with five and adjust after inspecting the results." />
          </div>
          <select
            id={uid + "TopK"}
            value={opts.k}
            onChange={(e) => set({ ...opts, k: +e.target.value })}
          >
            {Array.from({ length: 20 }, (_, i) => (
              <option key={i + 1}>{i + 1}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <div>
          <label htmlFor={uid + "Answermode"}>Answer mode</label>{" "}
          <Hint text="Quote a passage, generate an answer on your computer, or send selected text to Groq." />
        </div>
        <select
          id={uid + "Answermode"}
          value={opts.groq ? "groq" : opts.local ? "local" : "extract"}
          onChange={(e) =>
            set({
              ...opts,
              groq: e.target.value === "groq",
              local: e.target.value === "local",
            })
          }
        >
          <option value="extract">Extractive · local</option>
          <option value="local">Ollama · {idx.chat}</option>
          <option disabled={!idx.groq} value="groq">
            Groq · {idx.groq ?? "API key required"}
          </option>
        </select>
      </div>
      <small>
        {opts.groq
          ? "Questions and retrieved passages will be sent to Groq."
          : opts.local
            ? "Write a cited answer on this machine. Requires ollama pull " +
              idx.chat
            : "Quotes the highest-ranked passage. " +
              (idx.groq
                ? ""
                : "To enable Groq, set GROQ_API_KEY in .env and restart the API.")}
      </small>
      <Advanced idx={idx} opts={opts} set={set} />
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
  const uid = useId();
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
      <div className="field">
        <div>
          <label htmlFor={uid + "Chunkingstrategy"}>Chunking strategy</label>{" "}
          <Hint text="Control where the app cuts a document into searchable passages. Preserve sections to keep page references." />
        </div>
        <select
          id={uid + "Chunkingstrategy"}
          value={c.strategy}
          onChange={(e) => config({ ...c, strategy: e.target.value })}
        >
          <option value="sections">Preserve sections, pages and rows</option>
          <option value="semantic">Semantic · split near topic changes</option>
          <option value="window">Sliding window across each document</option>
        </select>
      </div>
      <div className="form-grid">
        <div className="field">
          <div>
            <label htmlFor={uid + "Chunksizewords"}>Chunk size (words)</label>{" "}
            <Hint text="Short passages find specific details. Longer passages can provide more surrounding context." />
          </div>
          <input
            id={uid + "Chunksizewords"}
            type="number"
            min="8"
            max="256"
            required
            value={c.size || ""}
            onChange={(e) => config({ ...c, size: +e.target.value })}
          />
        </div>
        <div className="field">
          <div>
            <label htmlFor={uid + "Overlapwords"}>Overlap (words)</label>{" "}
            <Hint text="Repeat this many words at the next boundary so a fact is less likely to be split in two." />
          </div>
          <input
            id={uid + "Overlapwords"}
            type="number"
            min="0"
            max={c.size - 1}
            required
            value={c.overlap}
            onChange={(e) => config({ ...c, overlap: +e.target.value })}
          />
        </div>
      </div>
      <small>
        {c.strategy === "sections"
          ? "Short sections stay intact. Overlap only applies within long sections."
          : c.strategy === "semantic"
            ? "Prefer sentence boundaries with the biggest change in meaning near your size limit."
            : "Each full window advances " + (c.size - c.overlap) + " words."}
      </small>
      <div className="field">
        <div>
          <label htmlFor={uid + "Embeddingmodel"}>Embedding model</label>{" "}
          <Hint text="Turns passages into lists of numbers so their meanings can be compared. Changing the model rebuilds the index." />
        </div>
        <select
          id={uid + "Embeddingmodel"}
          value={c.model}
          onChange={(e) => config({ ...c, model: e.target.value })}
        >
          <option value="all-minilm">all-minilm · Ollama</option>
          <option value="embeddinggemma">embeddinggemma · Ollama</option>
          <option value="local-tfidf">TF-IDF · offline lexical baseline</option>
        </select>
      </div>
      {c.model !== "local-tfidf" && (
        <small>
          Install locally with <code>ollama pull {c.model}</code>
        </small>
      )}
      <div className="row">
        <label className="row">
          <input
            type="checkbox"
            checked={c.contextual}
            onChange={(e) => config({ ...c, contextual: e.target.checked })}
          />
          Contextual embeddings
        </label>
        <Hint text="Include the source, section and a short lead-in from the previous passage when encoding. The original text stays intact." />
      </div>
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
      {idx.metadata.find((d) => d.name === c.source)?.pdf &&
        c.location.startsWith("Page ") && <PDFPage idx={idx} id={id} />}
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

type Mutate = (path: string, method: string, data?: unknown) => void;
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
  const [tag, tagged] = useState("");
  const [url, link] = useState("");
  const [pages, limit] = useState(1);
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
    mutate(
      "documents?replace=" + replace + "&tag=" + encodeURIComponent(tag),
      "POST",
      data,
    );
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
          {idx.metadata.some((d) => d.pdf) && (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => mutate("refresh-tables", "POST")}
            >
              Refresh PDF tables
            </button>
          )}
          <div className="row">
            <h2>Import documents</h2>
            <Hint text="Select several files in one go. You can keep asking questions while they are indexed. If any file fails, nothing is replaced." />
          </div>
          <input
            aria-label="Import tag"
            placeholder="Optional tag, e.g. Finance"
            maxLength={60}
            value={tag}
            onChange={(e) => tagged(e.target.value)}
          />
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
            <small>
              PDF, Word, Excel, PowerPoint, TXT, MD, CSV, JSON, JSONL, SQLite ·
              10 MiB each
            </small>
          </button>
          <input
            hidden
            type="file"
            ref={file}
            accept=".docx,.xlsx,.pptx,.md,.txt,.csv,.json,.jsonl,.db,.sqlite,.sqlite3,.pdf"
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
            Scanned pages use local OCR. Extracted text, vectors and source PDFs
            are saved in this workspace. Use trusted files.
          </small>
          <details className="advanced">
            <summary>Import a website</summary>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                mutate("web", "POST", { url, pages, tag });
              }}
            >
              <label>
                Public HTTPS page
                <input
                  required
                  type="url"
                  placeholder="https://example.org/guide"
                  value={url}
                  onChange={(e) => link(e.target.value)}
                />
              </label>
              <label>
                Pages to add
                <select value={pages} onChange={(e) => limit(+e.target.value)}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <small>
                Follows links on the same host. Website imports always append.
              </small>
              <button className="secondary" disabled={busy}>
                <Globe />
                Add web pages
              </button>
            </form>
          </details>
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
                <span>
                  {s}
                  <small className="doc-meta">
                    {idx.metadata.find((d) => d.name === s)?.tag} ·{" "}
                    {idx.chunks.filter((c) => c.source === s).length} chunks ·{" "}
                    {idx.metadata.find((d) => d.name === s)?.added}
                  </small>
                </span>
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
            {methods[r.request.method]} · Top {r.request.k} · {r.generator} ·{" "}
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
