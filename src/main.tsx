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
  ChevronRight,
  UserRound,
  FolderOpen,
  ScanSearch,
  GitCompareArrows,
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
import { Compare } from "./Compare";
import { Workbench } from "./Workbench";
import { Ask } from "./Ask";
import { Evaluate } from "./Lab";
import { Account, Workspace, Hint, Trace } from "./Guide";
import { defaults, workspace, submit } from "./core";
import { VectorMap } from "./Map";
import {
  Comparison,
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
  ["Workbench", Network],
  ["Compare RAG", GitCompareArrows],
] as const;
const titles = {
  account: "Local account",
  spaces: "Workspaces",
  settings: "Pipeline settings",
  map: "Reading the vector space",
  retrieval: "Compare retrieval methods",
  prompt: "Answer trace",
  help: "How to use RAG Explorer",
  examples: "Example questions",
  embeddings: "Embedding matrix",
};
type Panel = keyof typeof titles | number | null;
const steps = [
  "Import files and web pages. Each document stays in this workspace.",
  "Split long documents into passages you can search and cite. Change their size or overlap here.",
  "Turn each passage into a list of numbers that represents its meaning.",
  "Compare how meaning, exact terms and a combination of both rank the same passages.",
  "Inspect the context, time, cost and evidence behind the answer.",
];
function App() {
  const [compared, compare] = useState(location.hash === "#compare");
  const [visited, visit] = useState(false);
  const [expert, mode] = useState(location.hash === "#explorer" || compared);
  const [initialSource, scope] = useState("");
  useEffect(() => {
    const sync = () => {
      if (location.hash === "#compare") {
        compare(true);
        go(5);
        mode(true);
      } else {
        mode(location.hash === "#explorer");
      }
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function switchMode(showExpert: boolean) {
    mode(showExpert);
    location.hash = showExpert ? "explorer" : "ask";
    window.scrollTo(0, 0);
  }
  const [page, go] = useState(compared ? 5 : 0);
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
    workspace(d.workspace);
    setIndex(d);
    scope("");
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
      const d = await api<Index>("index").catch(async (e) => {
        if (!workspace()) throw e;
        workspace("");
        return api<Index>("index");
      });
      reset(d);
      if (d.sources.includes("RAG_Fundamentals.md") && d.sources.length === 5) {
        change(d.golden[0].question);
        if (expert && page === 0) await ask(d, d.golden[0].question, defaults);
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
        await submit("index", d.revision, "PUT", c, wait);
        next = await api<Index>("index");
        reset(next);
      }
      setOpts(o);
      close();
      if (q.trim() && next.chunks.length && !o.groq) await ask(next, q, o);
      else select(null);
    });
  }
  function mutate(
    path: string,
    method: string,
    data?: unknown,
    focusSource = "",
  ) {
    task("Rebuilding index", async () => {
      await submit(path, d.revision, method, data, wait);
      const next = await api<Index>("index");
      setOpts({ ...opts, source: "", tag: "", since: "" });
      reset(next);
      scope(focusSource);
      change("");
    });
  }
  function restore(r: Run) {
    go(0);
    select(r);
    change(r.request.question);
    const { question: _, ...options } = r.request;
    setOpts(options);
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
      opts.groq ? "Groq" : opts.local ? "Local model" : "Extractive",
      () => show("prompt"),
    ],
  ] as const;
  return (
    <>
      <header>
        <div className="container top">
          <button
            className="brand"
            aria-label="Home"
            onClick={() => switchMode(false)}
          >
            <img src="/logo.svg" alt="" />
            RAG Explorer
          </button>
          <nav className="mode-tabs" aria-label="Experience">
            <button aria-pressed={!expert} onClick={() => switchMode(false)}>
              <MessageSquareText />
              Ask Documents
            </button>
            <button aria-pressed={expert} onClick={() => switchMode(true)}>
              <SquareTerminal />
              RAG Explorer
            </button>
          </nav>
          <div className="row utility">
            <Hint text="Switch collections or start a private workspace for a new topic.">
              <button
                disabled={!!busy}
                className="switch"
                onClick={() => show("spaces")}
                aria-label="Workspaces"
              >
                <FolderOpen />
                <span>{d.spaces.find((s) => s.id === d.workspace)?.name}</span>
                <ChevronDown />
              </button>
            </Hint>
            <button
              className="icon"
              aria-label="How it works"
              onClick={() => show("help")}
            >
              <CircleHelp />
            </button>
            <Hint
              text={
                d.user
                  ? "Signed in as " + d.user
                  : "Save guest workspaces to an account on this server."
              }
            >
              <button
                aria-label="Local account"
                className="icon avatar"
                onClick={() => show("account")}
              >
                <UserRound />
              </button>
            </Hint>
          </div>
        </div>
        {expert && (
          <nav aria-label="Explorer tools" className="container tool-nav">
            {[0, 5, 1, 2, 3, 4].map((i) => {
              const [title, Icon] = tabs[i];
              return (
                <button
                  key={title}
                  onClick={() => {
                    if (i === 4) visit(true);
                    if (i === 5) compare(true);
                    history.replaceState(
                      null,
                      "",
                      i === 5 ? "#compare" : "#explorer",
                    );
                    go(i);
                  }}
                  className={i === page ? "active" : ""}
                >
                  <Icon />
                  {title}
                </button>
              );
            })}
          </nav>
        )}
      </header>
      <main className="container">
        {panel === null && alert}
        <div hidden={expert}>
          <Ask
            key={d.revision}
            idx={d}
            active={!expert}
            initialSource={initialSource}
            busy={busy}
            upload={(files) => {
              const body = new FormData();
              for (const file of files) body.append("files", file);
              mutate(
                "documents",
                "POST",
                body,
                files.length === 1 ? files[0].name : "",
              );
            }}
            manage={() => {
              go(1);
              switchMode(true);
            }}
            inspect={(r) => {
              restore(r);
              save((old) => [r, ...old.filter((x) => x !== r).slice(0, 19)]);
              hover(null);
              switchMode(true);
            }}
          />
        </div>
        <div hidden={!expert}>
          <div className="title row">
            <h1>
              {page === 5 ? "Traditional vs. agentic RAG" : tabs[page][0]}
            </h1>
            {page === 5 && (
              <Hint text="Run one question through two pipelines. The traditional side searches once. The agent chooses a tool and can search again until it finds enough evidence or reaches your limit." />
            )}
            {page === 0 && (
              <Hint text="Ask a question, open a source number in the answer and check the matching words. The pipeline below shows how it worked." />
            )}
            {busy && (
              <span className="progress">
                <LoaderCircle />
                {busy}
              </span>
            )}
            {page !== 5 && (
              <button
                className="secondary ml"
                disabled={!!busy}
                onClick={() => show("settings")}
              >
                <SlidersHorizontal />
                Pipeline settings
              </button>
            )}
          </div>
          {expert && page === 0 && (
            <>
              {run && "points" in run && (
                <p className="from-chat">
                  Viewing the original chat result. Run query to try the same
                  question with Playground settings.
                </p>
              )}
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
                {d.sources.includes("RAG_Fundamentals.md") && (
                  <button
                    type="button"
                    className="examples"
                    onClick={() => show("examples")}
                  >
                    Examples
                    <ChevronDown />
                  </button>
                )}
                <button
                  className="primary"
                  disabled={!!busy || !d.chunks.length || !q.trim()}
                >
                  <Play fill="currentColor" />
                  Run query
                </button>
              </form>
              <div
                className={
                  "pipeline" + (busy === "Running query" ? " running" : "")
                }
              >
                {stages.map(([Icon, name, detail, click], i) => (
                  <div className="stage" key={name}>
                    {i > 0 && <ArrowRight />}
                    <Hint text={steps[i]}>
                      <button onClick={click}>
                        <span className={"tile t" + i}>
                          <Icon />
                        </span>
                        <span>
                          <b>{name}</b>
                          <small>{detail}</small>
                        </span>
                      </button>
                    </Hint>
                  </div>
                ))}
              </div>
              {opts.source ||
              opts.tag ||
              opts.minimum ||
              opts.since ||
              opts.rerank ||
              opts.path !== "direct" ||
              opts.parent ||
              opts.rewrite ? (
                <button
                  className="active-search"
                  onClick={() => show("settings")}
                >
                  Search options ·{" "}
                  {[
                    opts.source,
                    opts.tag,
                    opts.minimum ? "Minimum " + opts.minimum : "",
                    opts.since,
                    opts.rerank === "cross"
                      ? "Cross-encoder"
                      : opts.rerank
                        ? "Reranked"
                        : "",
                    opts.path !== "direct" ? opts.path : "",
                    opts.parent ? "Surrounding context" : "",
                    opts.rewrite ? "Rewritten" : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}{" "}
                  <ChevronRight />
                </button>
              ) : null}
              {!!d.chunks.length ? (
                <div className="dashboard">
                  {run && run.request.question !== q && (
                    <small className="stale">
                      Showing results for “{run.request.question}”. Run the
                      edited query to refresh.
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
                        {run
                          ? (methods[run.score_kind as Options["method"]] ??
                            run.score_kind)
                          : methods[opts.method]}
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
                        {run && "points" in run
                          ? "Document chat"
                          : opts.groq
                            ? d.groq
                            : opts.local
                              ? "Ollama"
                              : "Extractive"}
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
                    {run && (
                      <div className="answer-footer row wrap">
                        <button className="link" onClick={() => show("prompt")}>
                          <ScanSearch />
                          Explain this answer
                          <ChevronRight />
                        </button>
                        {(run.checks.some((c) => c.status !== "Text match") ||
                          !run.hits.length) && (
                          <small>Review the evidence</small>
                        )}
                      </div>
                    )}
                  </section>
                </div>
              ) : (
                <section className="card pad empty">
                  <FolderOpen />
                  <h2>Add your first document</h2>
                  <p>
                    Import a file or a web page. Then ask a question to see
                    which passages support the answer.
                  </p>
                  <button className="primary" onClick={() => go(1)}>
                    Open Knowledge base
                    <ArrowRight />
                  </button>
                </section>
              )}
            </>
          )}
          {expert && page === 1 && (
            <Library
              key={d.revision}
              idx={d}
              mutate={mutate}
              busy={!!busy}
              open={show}
            />
          )}
          <div hidden={page !== 2}>
            <Evaluate
              key={d.revision}
              idx={d}
              opts={opts}
              open={show}
              locked={!!busy}
              apply={(c, o) => {
                go(0);
                apply(c, o);
              }}
            />
          </div>
          <div hidden={page !== 4}>
            {(page === 4 || visited) && (
              <Workbench
                key={d.revision}
                idx={d}
                question={q}
                runs={runs}
                open={show}
                inspect={(r) => {
                  restore(r);
                  save((old) => [
                    r,
                    ...old.filter((x) => x !== r).slice(0, 19),
                  ]);
                }}
              />
            )}
          </div>
          <div hidden={page !== 5}>
            {compared && (
              <Compare key={d.revision} idx={d} question={q} open={show} />
            )}
          </div>
          {page === 3 && <History runs={runs} restore={restore} />}
        </div>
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
          {panel === "account" && <Account idx={d} />}
          {panel === "spaces" && (
            <Workspace
              idx={d}
              onChange={(next) => {
                reset(next);
                change("");
                setOpts(defaults);
                go(next.chunks.length ? 0 : 1);
              }}
            />
          )}
          {panel === "settings" && (
            <>
              {busy && <p role="status">{busy}</p>}
              <Settings idx={d} opts={opts} busy={!!busy} apply={apply} />
            </>
          )}
          {typeof panel === "number" && (
            <Inspector
              idx={d}
              id={panel}
              run={page === 4 || page === 5 ? null : run}
            />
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
                original {d.dimensions} dimensions. Use 3D to rotate the
                projection around two axes. The heatmap compares each pair of
                displayed passages.
              </p>
            </div>
          )}
          {panel === "help" && (
            <div className="stack">
              <p>
                In Ask Documents, upload a file, ask a question and open the
                numbered sources. Follow-ups can use your last three questions
                in this chat. Reopen or delete conversations in Saved chats.
                Changes to the index archive earlier chats as read-only
                transcripts.
              </p>
              <p>
                In RAG Explorer, start with a sample question or import your own
                documents in Knowledge base. Your workspace saves changes
                locally. Register under Local account to keep access when the
                guest cookie expires.
              </p>
              <p>
                Click any pipeline step to see what happens there. Run a query
                and follow the lines to its sources. Open a ranked chunk to see
                its similarity calculation.
              </p>
              <p>
                In Compare RAG, run both pipelines on the same question. Click a
                passage number to check the source. Try one hit per search on a
                two-part question to see when the agent needs a second search.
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
                of float32 values · indexed in {time(d.elapsed)} · {d.reused}{" "}
                vectors reused on last build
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
                {run && "points" in run
                  ? "This is the original Ask Documents result. Running it again here uses Playground settings and starts a standalone query."
                  : opts.local
                    ? "Ollama writes an answer locally from the selected passages."
                    : opts.groq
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
                  <Trace run={run} open={show} revision={d.revision} />
                  <small>
                    Encoding and search · {time(run.retrieval_ms)}　 Answer ·{" "}
                    {time(run.generation_ms)}
                  </small>
                  <h3>
                    {run.system ? "Generation prompt" : "Retrieved context"}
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
