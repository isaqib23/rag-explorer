import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  GitBranch,
  GripVertical,
  LoaderCircle,
  Network,
  Play,
  Scale,
  X,
} from "lucide-react";
import {
  api,
  defaults,
  download,
  methods,
  number,
  time,
  type Options,
  type Index,
  type Run,
} from "./core";
import { Answer, type Reply } from "./Ask";
import "./workbench.css";

type Graph = {
  nodes: { label: string; count: number; hits: number[] }[];
  edges: { a: number; b: number; count: number; hits: number[] }[];
};
type Props = {
  idx: Index;
  runs: Run[];
  question: string;
  inspect: (r: Run) => void;
  open: (id: number) => void;
};
function Knowledge({
  idx,
  source,
  open,
}: {
  idx: Index;
  source: string;
  open: (id: number) => void;
}) {
  const [graph, load] = useState<Graph>();
  const [center, focus] = useState(0);
  const [neighbor, pick] = useState<number>();
  const [err, fail] = useState("");
  useEffect(() => {
    let current = true;
    api<Graph>("graph", idx.revision, "POST", { source })
      .then((g) => {
        if (current) load(g);
      })
      .catch((e) => {
        if (current) fail(e.message);
      });
    return () => {
      current = false;
    };
  }, [idx, source]);
  if (err) return <p role="alert">{err}</p>;
  if (!graph) return <small>Mapping connections…</small>;
  if (!graph.nodes.length)
    return <p>Choose a document with more names or concepts.</p>;
  const root = graph.nodes[center];
  const links = graph.edges
    .filter((e) => e.a === center || e.b === center)
    .slice(0, 8)
    .map((e, i) => ({ ...e, id: e.a === center ? e.b : e.a, i }));
  const edge = links.find((l) => l.id === neighbor);
  function choose(n: number) {
    focus(n);
    pick(undefined);
  }
  return (
    <section className="card pad stack">
      <div className="row wrap">
        <h2>Knowledge graph</h2>
        <select
          value={center}
          aria-label="Central concept"
          onChange={(e) => choose(+e.target.value)}
        >
          {graph.nodes.map((n, i) => (
            <option value={i} key={i}>
              {n.label} ({n.count})
            </option>
          ))}
        </select>
      </div>
      <p>
        Explore names and key terms that occur in the same passage. Select a
        neighbor to read the shared evidence. A link alone does not establish a
        real-world relationship.
      </p>
      <div className="graph-layout">
        <div className="concept-map">
          {links.map(({ i, id, count }) => {
            const angle = (2 * Math.PI * i) / links.length - Math.PI / 2;
            const left = 50 + 36 * Math.cos(angle),
              top = 50 + 37 * Math.sin(angle);
            return (
              <div key={id}>
                <svg viewBox="0 0 100 100" preserveAspectRatio="none">
                  <line
                    x1="50"
                    y1="50"
                    x2={left}
                    y2={top}
                    stroke={neighbor === id ? "#7956ec" : "#c6c3e5"}
                    strokeWidth={Math.min(1, 0.27 + 0.05 * count)}
                  />
                </svg>
                <button
                  className="concept"
                  style={{ left: left + "%", top: top + "%" }}
                  aria-pressed={neighbor === id}
                  onClick={() => pick(id)}
                  title={graph.nodes[id].label}
                >
                  {graph.nodes[id].label}
                  <small>{count}</small>
                </button>
              </div>
            );
          })}
          <button className="concept center" onClick={() => pick(undefined)}>
            {root.label}
          </button>
        </div>
        <div className="stack connections">
          <h3>
            {root.label}
            {edge && " + " + graph.nodes[edge.id].label}
          </h3>
          {edge && (
            <button className="link" onClick={() => choose(edge.id)}>
              Center on {graph.nodes[edge.id].label}
              <ArrowRight />
            </button>
          )}
          <small>
            {edge?.count ?? root.count} matching passages · showing up to 12
          </small>
          {(edge?.hits ?? root.hits).map((id) => (
            <button className="list-item" key={id} onClick={() => open(id)}>
              <b>
                {idx.chunks[id].source} · #{number(id)}
              </b>
              <p>{idx.chunks[id].text.slice(0, 165)}…</p>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

const blocks = [
  [
    "split",
    "Split question",
    "Search each part separately. Pair with Cross-encoder to rerank each shortlist.",
  ],
  ["rewrite", "Rewrite", "Clarify the search question with the local model."],
  ["graph", "Graph search", "Connect passages by shared terms."],
  ["multi", "Multi-hop", "Use the first result for a second search."],
  ["agent", "Local agent", "Let the model decide on a follow-up."],
  ["corrective", "Corrective", "Retry weak results with hybrid ranking."],
  ["rerank", "Rerank", "Score a shortlist with a second encoder."],
  [
    "cross",
    "Cross-encoder",
    "Read up to 20 matches with your question. Keep only the selected Top K.",
  ],
  [
    "parent",
    "Expand context",
    "Include neighboring words in the answer prompt.",
  ],
] as const;
const flag = (s: string): s is "rewrite" | "rerank" | "parent" =>
  ["rewrite", "rerank", "parent"].includes(s);
function Builder({
  opts,
  set,
  locked,
}: {
  opts: Options;
  set: (o: Options) => void;
  locked: boolean;
}) {
  const active = (id: string) =>
    id === "cross"
      ? opts.rerank === "cross"
      : flag(id)
        ? opts[id] === true
        : opts.path === id;
  const add = (id: string, remove = false) => {
    if (locked || !blocks.some((b) => b[0] === id)) return;
    set(
      id === "cross"
        ? { ...opts, rerank: remove ? false : "cross" }
        : flag(id)
          ? { ...opts, [id]: !remove }
          : { ...opts, path: remove ? "direct" : id },
    );
  };
  const pill = (id: string, label: string) => (
    <button
      key={id}
      className="pill-block"
      disabled={locked}
      onClick={() => add(id, true)}
    >
      {label} <X />
    </button>
  );
  return (
    <section className="card pad stack">
      <h2>Build a pipeline</h2>
      <p>
        Drag a step into the pipeline or click to toggle it. Each step goes into
        its execution order. Choose one search strategy at a time.
      </p>
      <div className="blocks">
        {blocks.map(([id, label, note]) => (
          <button
            key={id}
            disabled={locked}
            aria-pressed={active(id)}
            draggable
            onDragStart={(e) => e.dataTransfer.setData("text/plain", id)}
            onClick={() => add(id, active(id))}
          >
            <b>
              {active(id) ? <Check /> : <GripVertical />}
              {label}
            </b>
            <small>{note}</small>
          </button>
        ))}
      </div>
      <div
        className="chain row wrap"
        aria-label="Pipeline steps"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          add(e.dataTransfer.getData("text/plain"));
        }}
      >
        <b>Question</b>
        <ChevronRight />
        {opts.path === "split" && pill("split", "Split question")}
        {opts.rewrite && pill("rewrite", "Rewrite")}
        <select
          disabled={locked}
          aria-label="Pipeline search method"
          value={opts.method}
          onChange={(e) =>
            set({ ...opts, method: e.target.value as Options["method"] })
          }
        >
          {Object.entries(methods).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {blocks
          .filter(([id]) => id !== "rewrite" && id !== "split" && active(id))
          .map(([id, label]) => pill(id, label))}
        <select
          disabled={locked}
          aria-label="Pipeline result count"
          value={opts.k}
          onChange={(e) => set({ ...opts, k: +e.target.value })}
        >
          {Array.from({ length: 20 }, (_, i) => (
            <option key={i} value={i + 1}>
              Top {i + 1}
            </option>
          ))}
        </select>
        <ChevronRight />
        <select
          disabled={locked}
          aria-label="Pipeline answer"
          value={opts.local ? "local" : "quote"}
          onChange={(e) => set({ ...opts, local: e.target.value === "local" })}
        >
          <option value="quote">Quote</option>
          <option value="local">Local answer</option>
        </select>
      </div>
      {opts.path === "split" && (
        <small>
          {opts.rerank === "cross"
            ? "MiniLM scores up to 20 matches per part. "
            : ""}
          Top {opts.k} is shared across the whole question. Each part gets its
          best match first.
        </small>
      )}
    </section>
  );
}

function Result({
  run,
  open,
  inspect,
  label,
}: {
  run: Run;
  open: Props["open"];
  inspect: Props["inspect"];
  label: string;
}) {
  return (
    <section className="card pad stack">
      <h3>
        {label} · {methods[run.request.method]}
      </h3>
      <small>
        Top {run.request.k} · {run.generator} ·{" "}
        {time(run.retrieval_ms + run.generation_ms)}
        {run.reranking && (
          <>
            {" "}
            · Reranked {run.reranking.candidates.length} in{" "}
            {time(run.reranking.ms)}
          </>
        )}
        {run.usage.input > 0 && <> · {run.usage.input} input tokens</>}
        {run.parts && (
          <>
            {" "}
            · {run.parts.length} parts
            {run.timings.Rerank != null && (
              <> · Reranking {time(run.timings.Rerank)}</>
            )}
          </>
        )}
      </small>
      {run.parts?.map((part) => (
        <div className="row wrap" key={part.question}>
          <b>{part.question}</b>
          {part.kept.length ? (
            part.kept.map((id) => (
              <button key={id} className="link" onClick={() => open(id)}>
                #{number(id)}
              </button>
            ))
          ) : (
            <mark>No matching passage</mark>
          )}
        </div>
      ))}
      <p>
        {run.checks.length
          ? run.checks.map((c, i) => (
              <span key={i}>
                {c.status === "Text match" ? (
                  c.claim
                ) : (
                  <mark className="claim-review">{c.claim}</mark>
                )}{" "}
              </span>
            ))
          : run.answer}
      </p>
      {run.checks.some((c) => c.status !== "Text match") && (
        <small>
          Highlighted claims have missing citations or low word overlap. Inspect
          the trace for a model review.
        </small>
      )}
      <div className="row wrap">
        {run.hits.map((id) => (
          <button className="link" onClick={() => open(id)} key={id}>
            #{number(id)}
          </button>
        ))}
      </div>
      <button className="secondary" onClick={() => inspect(run)}>
        Inspect run <ArrowRight />
      </button>
      <button className="link" onClick={() => download("pipeline-trace", run)}>
        Export trace
      </button>
    </section>
  );
}

export function Workbench({ idx, runs, question, inspect, open }: Props) {
  const [tab, show] = useState(0);
  const [q, edit] = useState(question);
  const [file, scope] = useState("");
  const [busy, wait] = useState("");
  const [error, fail] = useState("");
  const [arena, put] = useState<Reply[]>([]);
  const [opts, configure] = useState<Options>({
    ...defaults,
    method: "hybrid",
  });
  const [baseline, pick] = useState<Run>();
  const [result, display] = useState<Run>();
  const [last, remember] = useState("");
  const locked = !!busy;
  function clear() {
    put([]);
    display(undefined);
    fail("");
  }
  async function run() {
    clear();
    remember(q);
    try {
      if (tab === 0) {
        for (const model of idx.models) {
          wait("Reading with " + model);
          const r = await api<Reply>("ask", idx.revision, "POST", {
            question: q,
            source: file,
            model,
          });
          put((old) => [...old, r]);
        }
      } else {
        wait("Running pipeline");
        display(
          await api<Run>("query", idx.revision, "POST", {
            ...opts,
            question: q,
            source: file,
          }),
        );
      }
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait("");
    }
  }
  return (
    <div className="stack workbench">
      <div className="row wrap rail">
        {[
          ["Model Arena", Scale],
          ["Pipeline builder", GitBranch],
          ["Knowledge graph", Network],
        ].map(([title, Icon], i) => (
          <button
            key={String(title)}
            disabled={locked}
            aria-pressed={tab === i}
            onClick={() => {
              show(i);
              fail("");
            }}
          >
            <Icon />
            {String(title)}
          </button>
        ))}
        <select
          className="ml"
          aria-label="Workbench documents"
          value={file}
          disabled={locked}
          onChange={(e) => {
            scope(e.target.value);
            clear();
          }}
        >
          <option value="">All documents</option>
          {idx.sources.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {tab === 2 ? (
        <Knowledge key={file} idx={idx} source={file} open={open} />
      ) : (
        <>
          {tab === 1 && (
            <Builder
              opts={opts}
              locked={locked}
              set={(o) => {
                configure(o);
                display(undefined);
              }}
            />
          )}
          <section className="card pad stack">
            <div className="row wrap">
              <h2>{tab ? "Replay a question" : "Compare local models"}</h2>
              {!!runs.length && (
                <select
                  className="ml"
                  aria-label="Replay a recent query"
                  disabled={locked}
                  value={baseline ? runs.indexOf(baseline) : ""}
                  onChange={(e) => {
                    const r = runs[+e.target.value];
                    pick(r);
                    edit(r.request.question);
                    scope(r.request.source);
                    clear();
                  }}
                >
                  <option disabled value="">
                    Use a recent question
                  </option>
                  {runs.map((r, i) => (
                    <option key={i} value={i}>
                      {r.request.question.slice(0, 65)} · {r.generator}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <p>
              {tab
                ? "Run the pipeline above with the current index. Pick a recent question to compare the old and new results."
                : "Each model answers the same question with the same search settings. Times include the local claim check and any model loading."}
            </p>
            <form
              className="row wrap"
              onSubmit={(e) => {
                e.preventDefault();
                run();
              }}
            >
              <input
                maxLength={1000}
                aria-label="Workbench question"
                value={q}
                onChange={(e) => {
                  edit(e.target.value);
                  clear();
                  pick(undefined);
                }}
                placeholder="Ask about your sources…"
                disabled={locked}
              />
              <button
                className="primary"
                disabled={locked || !q.trim() || !idx.chunks.length}
              >
                <Play />
                {tab ? "Run pipeline" : "Compare models"}
              </button>
            </form>
            {busy && (
              <span className="progress" role="status">
                <LoaderCircle />
                {busy}
              </span>
            )}
            {error && <p role="alert">{error}</p>}
          </section>
          {tab === 0 && (
            <div className="pair">
              {idx.models.map((m, i) => {
                const r = arena[i];
                return (
                  <section key={m} className="card stack pad">
                    <h3>{m}</h3>
                    {r ? (
                      <>
                        <small>
                          {time(r.retrieval_ms + r.generation_ms)} ·{" "}
                          {r.usage.input + r.usage.output} generation tokens ·{" "}
                          {r.flagged.length} withheld
                        </small>
                        <Answer idx={idx} reply={r} inspect={inspect} />
                      </>
                    ) : (
                      <p>
                        {busy
                          ? "Waiting for the result…"
                          : "Run a comparison to see a cited answer."}
                      </p>
                    )}
                  </section>
                );
              })}
            </div>
          )}
          {tab === 1 && result && (
            <>
              <small>Results for “{last}”</small>
              <div className="pair">
                {baseline && (
                  <Result
                    run={baseline}
                    label="Original"
                    inspect={inspect}
                    open={open}
                  />
                )}
                <Result
                  run={result}
                  label="New pipeline"
                  inspect={inspect}
                  open={open}
                />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
