import { useEffect, useState } from "react";
import {
  Play,
  Download,
  Sparkles,
  Save,
  Plus,
  Trash2,
  RotateCcw,
} from "lucide-react";
import {
  api,
  submit,
  download,
  time,
  modelName,
  number,
  type Options,
  type Config,
  type Gold,
  type Index,
  type Report,
  type Metric,
} from "./core";
import { OptionsForm } from "./Tools";
import { Hint } from "./Guide";

type Trial = Report & {
  config: Config;
  objective: number;
  chunks: number;
  tokens: number;
  judge_tokens?: number;
  cost: number;
  query_ms: number;
  build_ms: number;
  error?: string;
};
type Setup = {
  name: string;
  variants: Config[];
  evaluation: Options & { cases: Gold[] };
};
type RecordItem = {
  name: string;
  id: string;
  signature: string;
  revision: string;
  created: number;
  setup: Setup;
  trials: Trial[];
};
const labels = {
  hit: "Hit rate",
  mrr: "MRR",
  precision: "Precision",
  recall: "Recall",
  faithfulness: "Faithfulness",
};
const help = {
  hit: "How often at least one relevant passage was found.",
  mrr: "The average reciprocal position of the first correct match. A match in second place earns 0.5.",
  precision: "The share of requested slots containing relevant passages.",
  recall: "The share of all labeled passages found.",
  faithfulness:
    "Generated answers use a model to estimate support for factual claims. Local quotes only check for an exact match. No-answer cases are excluded.",
};
const keys = Object.keys(labels) as Metric[];
function display(k: Metric, n: number | null) {
  return n === null
    ? "—"
    : k === "mrr"
      ? n.toFixed(3)
      : (100 * n).toFixed(1) + "%";
}
const description = (c: Config) =>
  [
    modelName(c.model),
    c.strategy,
    c.size + " words",
    c.overlap + " overlap",
    c.contextual ? "contextual" : "",
  ]
    .filter(Boolean)
    .join(" · ");
function trialName(r: RecordItem, i: number) {
  return (
    r.name +
    " · " +
    new Date(r.created).toLocaleString() +
    " · " +
    r.setup.evaluation.method +
    " @" +
    r.setup.evaluation.k +
    " · v" +
    i
  );
}
export function Evaluate({
  idx,
  opts,
  open,
  apply,
  locked,
}: {
  idx: Index;
  opts: Options;
  open: (id: number) => void;
  apply: (c: Config, o: Options) => void;
  locked: boolean;
}) {
  const [o, set] = useState(opts);
  const [cases, edit] = useState<Gold[]>(
    idx.sources.includes("RAG_Fundamentals.md")
      ? idx.golden
      : [{ question: "", evidence: [""] }],
  );
  const [history, save] = useState<RecordItem[]>([]);
  const [name, title] = useState("Baseline");
  const [mode, choose] = useState("single");
  const [custom, variants] = useState<Config[]>([]);
  const [id, pick] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState("");
  const [reviewed, review] = useState(true);
  const [json, raw] = useState("");
  const [tab, view] = useState(0);
  const [chosen, select] = useState(0);
  const active = history.find((h) => h.id === id) ?? history[0];
  const setup = active?.setup.evaluation;
  const selected = active?.trials[chosen] ?? active?.trials[0];
  const previous = history
    .slice(history.findIndex((h) => h.id === active?.id) + 1)
    .find(
      (h) =>
        h.signature === active?.signature &&
        JSON.stringify(h.setup.evaluation.cases) ===
          JSON.stringify(setup?.cases) &&
        !h.trials[0].error,
    );
  const c = idx.config;
  const configs =
    mode === "custom"
      ? custom
      : mode === "models"
        ? ["all-minilm", "embeddinggemma", "local-tfidf"].map((model) => ({
            ...c,
            model,
          }))
        : mode === "tune"
          ? [
              c,
              ...[
                [32, 4],
                [64, 12],
                [96, 16],
                [128, 24],
              ].map(([size, overlap]) => ({
                ...c,
                size,
                overlap,
                strategy: "window",
              })),
              { ...c, strategy: "semantic" },
            ]
          : [c];
  const unique = configs.filter(
    (v, i, a) => a.findIndex((x) => description(v) === description(x)) === i,
  );
  async function load() {
    const archive = await api<RecordItem[]>("experiments");
    save(archive);
  }
  useEffect(() => {
    load().catch((e) => fail(e.message));
  }, []);
  async function run() {
    fail("");
    if (!reviewed) {
      fail("Review the suggested questions and evidence before running.");
      return;
    }
    if (
      !cases.length ||
      cases.some(
        (q) =>
          !q.question.trim() ||
          !q.evidence.length ||
          q.evidence.some((p) => !p.trim()),
      )
    ) {
      fail("Each question needs an exact phrase from a document.");
      return;
    }
    if (
      o.groq &&
      !confirm(
        "Send questions and passages to Groq for generation and judging? Up to " +
          2 * cases.length * unique.length +
          " requests.",
      )
    )
      return;
    wait("Starting…");
    try {
      const result = await submit(
        "experiments",
        idx.revision,
        "POST",
        {
          name: name.trim() || "Trial",
          variants: unique,
          evaluation: { ...o, cases },
        },
        wait,
      );
      await load();
      pick(result.experiment!);
      select(0);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait("");
    }
  }
  async function draft() {
    wait("Drafting locally…");
    fail("");
    try {
      const next = await api<Gold[]>("drafts", idx.revision, "POST", {});
      edit(next);
      review(false);
      view(0);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait("");
    }
  }
  function restore(r: RecordItem) {
    const { cases, ...options } = r.setup.evaluation;
    edit(cases);
    set(options);
    title(r.name);
    variants(r.setup.variants);
    choose("custom");
    review(true);
    view(0);
    fail("");
  }
  function update(q: Gold) {
    edit(cases.map((old, i) => (i === tab ? q : old)));
  }
  const item = cases[tab];
  const best = active?.trials
    .filter((t) => !t.error)
    .sort((a, b) => b.objective - a.objective)[0];
  return (
    <div className="library lab">
      <section className="card pad stack">
        <div className="row">
          <h2>Test questions</h2>
          <Hint text="A golden dataset is a set of questions with known evidence. Use exact snippets that a good result should include." />
        </div>
        <small>
          Choose a question and check its expected evidence. A passage
          containing any listed phrase counts as relevant.
        </small>
        <div className="row wrap pages">
          {cases.map((q, i) => (
            <button
              key={i}
              title={q.question}
              className={i === tab ? "current" : ""}
              onClick={() => view(i)}
            >
              {i + 1}
            </button>
          ))}
          <button
            aria-label="Add question"
            disabled={cases.length >= 50}
            onClick={() => {
              view(cases.length);
              edit([...cases, { question: "", evidence: [""] }]);
            }}
          >
            <Plus />
          </button>
        </div>
        {item && (
          <>
            <label>
              Test question
              <input
                value={item.question}
                placeholder="What is the return period?"
                onChange={(e) => update({ ...item, question: e.target.value })}
              />
            </label>
            <label>
              Evidence · one phrase per line
              <textarea
                className="short"
                placeholder="within 30 days"
                value={item.evidence.join("\n")}
                onChange={(e) =>
                  update({ ...item, evidence: e.target.value.split("\n") })
                }
              />
            </label>
            <button
              className="link"
              disabled={cases.length === 1}
              onClick={() => {
                edit(cases.filter((_, i) => i !== tab));
                view(0);
              }}
            >
              <Trash2 />
              Remove question
            </button>
          </>
        )}
        <button
          className="secondary"
          disabled={!!busy || !idx.chunks.length}
          onClick={draft}
        >
          <Sparkles />
          Draft with local model
        </button>
        {!reviewed && (
          <label className="row">
            <input type="checkbox" onChange={() => review(true)} />I checked the
            draft questions and evidence
          </label>
        )}
        <details className="advanced">
          <summary>Import or export questions</summary>
          <div className="stack">
            <button
              className="link"
              onClick={() => {
                edit(idx.golden);
                view(0);
                review(true);
              }}
            >
              Load sample questions
            </button>
            <textarea
              aria-label="Golden dataset JSON"
              placeholder="Paste a JSON array of questions and evidence"
              value={json}
              onChange={(e) => raw(e.target.value)}
            />
            <button
              className="secondary"
              onClick={() => {
                try {
                  const list = JSON.parse(json);
                  if (
                    !Array.isArray(list) ||
                    !list.length ||
                    !list.every(
                      (q) =>
                        typeof q.question === "string" &&
                        Array.isArray(q.evidence) &&
                        q.evidence.every((e: unknown) => typeof e === "string"),
                    )
                  )
                    throw Error();
                  edit(list);
                  view(0);
                  review(true);
                  fail("");
                } catch {
                  fail(
                    "Provide a JSON array with question strings and evidence arrays.",
                  );
                }
              }}
            >
              Import JSON
            </button>
            <button
              className="link"
              onClick={() => download("questions", cases)}
            >
              Export JSON
            </button>
          </div>
        </details>
        <h2>Experiment</h2>
        <label>
          Name
          <input
            maxLength={80}
            value={name}
            onChange={(e) => title(e.target.value)}
          />
        </label>
        <label>
          Compare
          <select value={mode} onChange={(e) => choose(e.target.value)}>
            <option value="single">Current index</option>
            <option value="models">Three embedding models</option>
            <option value="tune">Find chunk size & overlap</option>
            {custom.length > 0 && (
              <option value="custom">Saved settings</option>
            )}
          </select>
        </label>
        <OptionsForm opts={o} set={set} idx={idx} />
        <button
          className="primary"
          disabled={locked || !!busy || !idx.chunks.length}
          onClick={run}
        >
          <Play />
          Run evaluation
        </button>
        <small>
          {unique.length} configurations × {cases.length} questions · saves
          automatically
        </small>
        {busy && <span role="status">{busy}</span>}
        {error && <p role="alert">{error}</p>}
      </section>
      <div className="stack">
        {!active ? (
          <section className="card pad stack">
            <h2>Compare how well search works</h2>
            <p>
              Start with the current settings. Run again with another search
              method to see what improved and which questions got worse.
            </p>
            {keys.map((k) => (
              <div key={k} className="definition">
                <b>{labels[k]}</b>
                <p>{help[k]}</p>
              </div>
            ))}
          </section>
        ) : (
          <>
            <section className="card pad stack">
              <div className="row wrap">
                <h2>Saved experiments</h2>
                <button
                  className="icon ml"
                  aria-label="Restore experiment"
                  onClick={() => restore(active)}
                >
                  <RotateCcw />
                </button>
                <button
                  className="icon"
                  aria-label="Export results"
                  onClick={() => download("experiment", active)}
                >
                  <Download />
                </button>
              </div>
              <select
                aria-label="Saved experiments"
                value={active.id}
                onChange={(e) => {
                  pick(e.target.value);
                  select(0);
                }}
              >
                {history.map((h, i) => (
                  <option key={h.id} value={h.id}>
                    {trialName(h, history.length - i)}
                  </option>
                ))}
              </select>
              {active.signature !== idx.signature && (
                <p role="alert">
                  The source documents changed. Results refer to the previous
                  collection.
                </p>
              )}
              <button className="link" onClick={() => restore(active)}>
                <RotateCcw />
                Load settings and questions to rerun
              </button>
              {best && (
                <>
                  <h3>
                    {active.trials.length > 1
                      ? "Best tested settings"
                      : "Tested settings"}
                  </h3>
                  <p>{description(best.config)}</p>
                  <small>
                    Recommendations average MRR, recall and precision. The prior
                    row shows the first trial of the last run with the same
                    documents and questions. A lower rank for the first correct
                    result counts as a regression.
                  </small>
                </>
              )}
              {!setup?.groq && !setup?.local && (
                <small>
                  In quote mode, faithfulness measures an exact copy. This alone
                  does not establish accuracy or relevance.
                </small>
              )}
              <div className="overflow">
                <table>
                  <thead>
                    <tr>
                      <th>Trial</th>
                      {keys.map((k) => (
                        <th key={k}>
                          {labels[k]} <Hint text={help[k]} />
                        </th>
                      ))}
                      <th>Avg. time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {active.trials.map((t, i) => (
                      <tr key={i} className={chosen === i ? "selected" : ""}>
                        <td>
                          <button className="link" onClick={() => select(i)}>
                            #{i + 1}{" "}
                            {active.trials.length > 1 &&
                            active.trials.every(
                              (candidate) =>
                                candidate.config.model === t.config.model,
                            )
                              ? t.config.strategy +
                                " " +
                                t.config.size +
                                "/" +
                                t.config.overlap
                              : modelName(t.config.model)}{" "}
                            {t === best && active.trials.length > 1 ? "★" : ""}
                          </button>
                        </td>
                        {t.error ? (
                          <td colSpan={6}>Failed · select for details</td>
                        ) : (
                          <>
                            {keys.map((k) => (
                              <td key={k}>{display(k, t.scores[k])}</td>
                            ))}
                            <td>{time(t.query_ms)}</td>
                          </>
                        )}
                      </tr>
                    ))}
                    {previous && (
                      <tr>
                        <td>
                          {previous.setup.evaluation.method} @
                          {previous.setup.evaluation.k} (prior)
                        </td>
                        {keys.map((k) => (
                          <td key={k}>
                            {display(k, previous.trials[0].scores[k])}
                          </td>
                        ))}
                        <td>{time(previous.trials[0].query_ms)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {selected && (
                <>
                  <b>
                    Trial {chosen + 1} · {description(selected.config)}
                  </b>
                  {selected.error ? (
                    <p role="alert">{selected.error}</p>
                  ) : (
                    <>
                      <small>
                        {selected.chunks} passages · build{" "}
                        {time(selected.build_ms)} · {selected.tokens} answer
                        tokens ·{" "}
                        {selected.judge_tokens !== undefined
                          ? selected.judge_tokens + " review tokens · "
                          : "answer only · "}
                        {setup?.groq
                          ? "estimated $" + selected.cost.toFixed(6)
                          : "local generation"}
                      </small>
                      <button
                        className="secondary"
                        disabled={locked || idx.signature !== active.signature}
                        onClick={() => {
                          const { cases: _, ...options } =
                            active.setup.evaluation;
                          apply(selected.config, options);
                        }}
                      >
                        <Save />
                        Use these settings in Playground
                      </button>
                    </>
                  )}
                </>
              )}
            </section>
            {selected && !selected.error && (
              <section className="card pad stack">
                <h2>Question breakdown</h2>
                {selected.rows.map((r, i) => {
                  const past = previous?.trials[0]?.rows[i]?.scores.mrr;
                  const decline = past != null && past > (r.scores.mrr ?? 0);
                  return (
                    <details key={i}>
                      <summary>
                        {r.question} · MRR {r.scores.mrr?.toFixed(2)}{" "}
                        {decline && (
                          <span className="danger">↓ Regression</span>
                        )}
                      </summary>
                      <p>{r.answer}</p>
                      <small>
                        {r.scores.hit ? "Evidence found" : "Retrieval miss"} ·
                        Relevant{" "}
                        {r.relevant.map((id) => "#" + number(id)).join(", ")}
                      </small>
                      <div className="row wrap">
                        {r.hits.map((id) => (
                          <button
                            className="link"
                            key={id}
                            disabled={
                              active.signature !== idx.signature ||
                              description(idx.config) !==
                                description(selected.config)
                            }
                            onClick={() => open(id)}
                          >
                            {r.relevant.includes(id) ? "✓ " : ""}#{number(id)}
                          </button>
                        ))}
                      </div>
                    </details>
                  );
                })}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
