import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowRight,
  Boxes,
  Braces,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Copy,
  Database,
  Download,
  FileStack,
  FileText,
  Github,
  History as HistoryIcon,
  Layers,
  ListFilter,
  LoaderCircle,
  MessageSquareText,
  Network,
  Play,
  Search,
  SlidersHorizontal,
  Sparkles,
  SquareTerminal,
  X,
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import {
  api,
  color,
  download,
  methods,
  modelName,
  number,
  score,
  time,
  type Config,
  type Index,
  type Options,
  type Run,
} from "./core";
import { VectorMap } from "./Map";
import {
  Comparison,
  Evaluate,
  History,
  Inspector,
  Library,
  Modal,
  Settings,
} from "./Tools";

const tabs = [
  ["Playground", SquareTerminal],
  ["Knowledge base", Database],
  ["Evaluation", Activity],
  ["History", HistoryIcon],
] as const;
const titles = {
  settings: "Pipeline settings",
  map: "Reading the vector space",
  retrieval: "Compare retrieval methods",
  prompt: "Answer trace",
  help: "Explore the pipeline",
  examples: "Example questions",
  embeddings: "Embedding matrix",
};
type Panel = keyof typeof titles | number | null;
const defaults: Options = { method: "cosine", k: 5, groq: false };
function App() {
  const [page, go] = useState(0);
  const [idx, setIndex] = useState<Index>();
  const [opts, setOpts] = useState(defaults);
  const [q, change] = useState("");
  const [busy, wait] = useState("");
  const [error, fail] = useState("");
  const [panel, show] = useState<Panel>(null);
  const [run, select] = useState<Run | null>(null);
  const [focus, hover] = useState<number | null>(null);
  const [runs, save] = useState<Run[]>([]);
  const [copied, copy] = useState(false);
  async function task(label: string, fn: () => Promise<void>) {
    wait(label);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait("");
    }
  }
  function close() {
    show(null);
    fail("");
  }
  function reset(d: Index) {
    setIndex(d);
    show(null);
    select(null);
    save([]);
    hover(null);
  }
  async function ask(d: Index, question: string, options: Options) {
    const r = await api<Run>("query", d.revision, "POST", {
      ...options,
      question,
    });
    select(r);
    save((old) => [r, ...old.slice(0, 19)]);
    hover(null);
    copy(false);
  }
  useEffect(() => {
    task("Loading the index", async () => {
      const d = await api<Index>("index");
      reset(d);
      if (d.sources.includes("RAG_Fundamentals.md")) {
        change(d.golden[0].question);
        await ask(d, d.golden[0].question, defaults);
      }
    });
  }, []);
  const alert = error && (
    <div className="error" role="alert">
      {error}
      <button aria-label="Dismiss" className="icon ml" onClick={() => fail("")}>
        <X />
      </button>
    </div>
  );
  if (!idx)
    return (
      <div className="loading">
        <img src="/logo.svg" alt="" />
        {busy || error}
        {error && (
          <button className="secondary" onClick={() => location.reload()}>
            Retry
          </button>
        )}
      </div>
    );
  const d = idx;
  function apply(c: Config, o: Options) {
    task("Applying settings", async () => {
      let next = d;
      if (JSON.stringify(c) !== JSON.stringify(d.config)) {
        next = await api<Index>("index", d.revision, "PUT", c);
        reset(next);
      }
      setOpts(o);
      close();
      if (q.trim() && next.chunks.length && !o.groq) await ask(next, q, o);
      else select(null);
    });
  }
  function mutate(path: string, method: string, data?: FormData) {
    task("Rebuilding index", async () => {
      const next = await api<Index>(path, d.revision, method, data);
      reset(next);
      change("");
    });
  }
  function restore(r: Run) {
    go(0);
    select(r);
    change(r.request.question);
    setOpts({ method: r.request.method, k: r.request.k, groq: r.request.groq });
    copy(false);
  }
  const stages = [
    [FileStack, "Ingestion", d.sources.length + " documents", () => go(1)],
    [Boxes, "Chunking", d.chunks.length + " chunks", () => show("settings")],
    [
      Network,
      "Embedding",
      modelName(d.config.model) + " · " + d.dimensions + "D",
      () => show("embeddings"),
    ],
    [
      Search,
      "Retrieval",
      "Top " +
        opts.k +
        " · " +
        (opts.method === "cosine" ? "Cosine" : methods[opts.method]),
      () => show("retrieval"),
    ],
    [
      Sparkles,
      "Generation",
      opts.groq ? "Groq" : "Extractive",
      () => show("prompt"),
    ],
  ] as const;
  return (
    <>
      <header>
        <div className="container top">
          <button className="brand" onClick={() => go(0)}>
            <img src="/logo.svg" alt="" />
            RAG Explorer
          </button>
          <nav>
            {tabs.map(([title, Icon], i) => (
              <button
                key={title}
                onClick={() => go(i)}
                className={i === page ? "active" : ""}
              >
                <Icon />
                {title}
              </button>
            ))}
          </nav>
          <div className="row utility">
            <span className="status" title="In-memory index">
              <i />
              Local
            </span>
            <button
              className="icon"
              aria-label="How it works"
              onClick={() => show("help")}
            >
              <CircleHelp />
            </button>
            <a
              className="icon"
              aria-label="GitHub repository"
              href="https://github.com/isaqib23/rag-explorer"
              target="_blank"
              rel="noreferrer"
            >
              <Github />
            </a>
          </div>
        </div>
      </header>
      <main className="container">
        <div className="title row">
          <h1>{tabs[page][0]}</h1>
          {busy && (
            <span className="progress">
              <LoaderCircle />
              {busy}
            </span>
          )}
          <button
            className="secondary ml"
            disabled={!!busy}
            onClick={() => show("settings")}
          >
            <SlidersHorizontal />
            Pipeline settings
          </button>
        </div>
        {panel === null && alert}
        {page === 0 && (
          <>
            <form
              className="card query row"
              onSubmit={(e) => {
                e.preventDefault();
                if (q.trim() && !busy)
                  task("Running query", () => ask(d, q, opts));
              }}
            >
              <Sparkles />
              <input
                aria-label="Question"
                placeholder="Ask a question about your documents…"
                value={q}
                maxLength={1000}
                onChange={(e) => change(e.target.value)}
              />
              <button
                type="button"
                className="examples"
                onClick={() => show("examples")}
              >
                Examples
                <ChevronDown />
              </button>
              <button
                className="primary"
                disabled={!!busy || !d.chunks.length || !q.trim()}
              >
                <Play fill="currentColor" />
                Run query
              </button>
            </form>
            <div className="pipeline">
              {stages.map(([Icon, name, detail, click], i) => (
                <div className="stage" key={name}>
                  {i > 0 && <ArrowRight />}
                  <button onClick={click}>
                    <span className={"tile t" + i}>
                      <Icon />
                    </span>
                    <span>
                      <b>{name}</b>
                      <small>{detail}</small>
                    </span>
                  </button>
                </div>
              ))}
            </div>
            {!!d.chunks.length ? (
              <div className="dashboard">
                {run && run.request.question !== q && (
                  <small className="stale">
                    Showing results for “{run.request.question}”. Run the edited
                    query to refresh.
                  </small>
                )}
                <VectorMap
                  idx={d}
                  run={run}
                  open={show}
                  focus={focus}
                  hover={hover}
                  explain={() => show("map")}
                />
                <section className="card results">
                  <div className="panel-title">
                    <Layers />
                    <h2>Retrieved chunks</h2>
                    <span className="badge">{run?.hits.length ?? 0}</span>
                    <button
                      className="method ml"
                      onClick={() => show("retrieval")}
                    >
                      <ListFilter />
                      {methods[opts.method]}
                    </button>
                  </div>
                  <div className="hits" key={run?.request.question}>
                    {run?.hits.map((id, i) => {
                      const c = d.chunks[id],
                        t = color(d, c.source);
                      return (
                        <button
                          key={id}
                          className={"hit " + (focus === id ? "hover" : "")}
                          onClick={() => {
                            hover(null);
                            show(id);
                          }}
                          onMouseEnter={() => hover(id)}
                          onMouseLeave={() => hover(null)}
                        >
                          <div className="row">
                            <span className="rank">{i + 1}</span>
                            <FileText style={{ color: t }} />
                            <b>{c.source}</b>
                            <small>#{number(id)}</small>
                            <span className="value ml">
                              <span className="track">
                                <i
                                  style={{
                                    width:
                                      Math.min(
                                        100,
                                        (100 * run.scores[id]) /
                                          (opts.method === "cosine"
                                            ? 1
                                            : run.scores[run.hits[0]]),
                                      ) + "%",
                                  }}
                                />
                              </span>
                              {score(run, id)}
                            </span>
                          </div>
                          <p>{c.text}</p>
                        </button>
                      );
                    })}
                    {!run?.hits.length && (
                      <p className="pad">
                        {run
                          ? "No positive matches. Try another search."
                          : "Run a query to rank the indexed passages."}
                      </p>
                    )}
                  </div>
                </section>
                <section className="card answer">
                  <div className="panel-title">
                    <MessageSquareText />
                    <h2>Answer</h2>
                    <span className="badge">
                      {opts.groq ? d.groq : "Extractive"}
                    </span>
                    {run && (
                      <>
                        <small className="ml row">
                          <Clock3 />
                          {time(run.retrieval_ms + run.generation_ms)}
                        </small>
                        <button
                          className="icon"
                          aria-label="Inspect answer trace"
                          onClick={() => show("prompt")}
                        >
                          <Braces />
                        </button>
                        <button
                          className="icon"
                          aria-label="Copy answer"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(run.answer);
                              copy(true);
                              setTimeout(() => copy(false), 2000);
                            } catch {
                              fail(
                                "Clipboard access unavailable. Select the answer text to copy it.",
                              );
                            }
                          }}
                        >
                          {copied ? <Check /> : <Copy />}
                        </button>
                      </>
                    )}
                  </div>
                  <p>
                    {run
                      ? run.answer.split(/(\[\d+\])/).map((s, i) => {
                          const id = run.hits[Number(s.slice(1, -1)) - 1];
                          return i % 2 && id !== undefined ? (
                            <button
                              className="cite"
                              key={i}
                              onClick={() => show(id)}
                            >
                              {s}
                            </button>
                          ) : (
                            s
                          );
                        })
                      : "Run a query to see the answer and citations."}
                  </p>
                </section>
              </div>
            ) : (
              <button className="secondary" onClick={() => go(1)}>
                Import documents to start
              </button>
            )}
          </>
        )}
        {page === 1 && (
          <Library
            key={d.revision}
            idx={d}
            mutate={mutate}
            busy={!!busy}
            open={show}
          />
        )}
        <div hidden={page !== 2}>
          <Evaluate key={d.revision} idx={d} opts={opts} open={show} />
        </div>
        {page === 3 && <History runs={runs} restore={restore} />}
      </main>
      {panel !== null && (
        <Modal
          title={
            typeof panel === "number"
              ? "Chunk #" + number(panel)
              : titles[panel]
          }
          close={close}
        >
          {alert}
          {panel === "settings" && (
            <Settings idx={d} opts={opts} busy={!!busy} apply={apply} />
          )}
          {typeof panel === "number" && (
            <Inspector idx={d} id={panel} run={run} />
          )}
          {panel === "examples" &&
            d.golden.map((g) => (
              <button
                className="list-item"
                key={g.question}
                onClick={() => {
                  change(g.question);
                  close();
                }}
              >
                {g.question}
              </button>
            ))}
          {panel === "map" && (
            <div className="stack">
              <p>
                Every dot is a chunk. Hover to preview it, click to inspect its
                coordinates, or drag the background to rotate the map.
              </p>
              <p>
                <b>By source</b> groups points by document using their projected
                positions within each group. Retrieved chunks form a separate
                ring ordered by rank around the query. Lines connect each match
                to the question.
              </p>
              <p>
                <b>PCA 2D</b> projects the vectors onto two high-variance
                directions. The axes are scaled independently. Rankings use the
                original {d.dimensions} dimensions.
              </p>
            </div>
          )}
          {panel === "help" && (
            <div className="stack">
              <p>
                Start with a sample question or import your own documents in
                Knowledge base. Your collection lives in server memory.
              </p>
              <p>
                Click any pipeline step to see what happens there. Run a query
                and follow the lines to its sources. Open a ranked chunk to see
                its similarity calculation.
              </p>
              <p>
                Try another retrieval method in Pipeline settings and compare
                results under Evaluation. History reopens previous runs in this
                tab.
              </p>
            </div>
          )}
          {panel === "embeddings" && (
            <div className="stack">
              <p>
                {d.config.model === "local-tfidf"
                  ? "Offline lexical vectors use hashed TF-IDF. To try semantic embeddings, start Ollama and select a model in settings."
                  : "Ollama encodes each chunk and question locally using " +
                    d.config.model +
                    "."}{" "}
                The index normalizes every nonzero vector to unit length.
              </p>
              <p>
                {d.chunks.length} rows × {d.dimensions} dimensions ·{" "}
                {((d.chunks.length * d.dimensions * 4) / 1024).toFixed(1)} KiB
                of float32 values · indexed in {time(d.elapsed)}
              </p>
              <button className="secondary" onClick={() => show("settings")}>
                Change model
              </button>
              {run && (
                <details>
                  <summary>Query vector</summary>
                  <pre>{JSON.stringify(run.vector, null, 2)}</pre>
                </details>
              )}
            </div>
          )}
          {panel === "retrieval" && (
            <div className="stack">
              {run && <Comparison idx={d} run={run} open={show} />}
              <p>
                <b>Cosine similarity</b> ranks by the dot product of normalized
                vectors. Scores range from −1 to 1.
              </p>
              <p>
                <b>BM25</b> rewards matching terms using their rarity, frequency
                and passage length.
              </p>
              <p>
                <b>Hybrid</b> adds 1 / (60 + rank) from each positive signal.
                Ties share a rank.
              </p>
              <small>
                Only positive matches are shown. Bars show cosine values or the
                fraction of the best BM25 or hybrid score.
              </small>
              <button className="secondary" onClick={() => show("settings")}>
                Change retrieval method
              </button>
            </div>
          )}
          {panel === "prompt" && (
            <div className="stack">
              <p>
                {opts.groq
                  ? "Groq uses " +
                    d.groq +
                    " to answer from the supplied context."
                  : "Extractive mode quotes the first match verbatim. No language model receives the context."}
              </p>
              <button className="secondary" onClick={() => show("settings")}>
                Change answer mode
              </button>
              {run && (
                <>
                  <small>
                    Encoding and search · {time(run.retrieval_ms)}　 Answer ·{" "}
                    {time(run.generation_ms)}
                  </small>
                  <h3>
                    {run.system ? "Prompt sent to Groq" : "Retrieved context"}
                  </h3>
                  <pre>
                    {run.system}
                    {"\n"}
                    {JSON.stringify(run.prompt, null, 2)}
                  </pre>
                  <button
                    className="secondary"
                    onClick={() =>
                      download("query-trace", {
                        ...run,
                        config: d.config,
                        sources: run.hits.map((id) => d.chunks[id]),
                      })
                    }
                  >
                    <Download />
                    Export trace
                  </button>
                </>
              )}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
