import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Bot,
  Split,
  Check,
  CircleAlert,
  Download,
  FileText,
  GitCompareArrows,
  LoaderCircle,
  Search,
  Square,
  Timer,
} from "lucide-react";
import {
  api,
  download,
  headers,
  methods,
  number,
  time,
  type Index,
} from "./core";
import { Hint } from "./Guide";
import "./compare.css";

const modes = ["traditional", "decomposed", "agentic"] as const;
const pair = ["traditional", "agentic"] as const;
type Review = { covered: boolean[]; supported: boolean[] };
function Result({ label, flags }: { label: string; flags: boolean[] }) {
  return (
    <div>
      <span>{label}</span>
      <b>
        {flags.length
          ? flags.filter(Boolean).length + " / " + flags.length
          : "N/A"}
      </b>
    </div>
  );
}
type Mode = (typeof modes)[number];
type Settings = {
  question: string;
  k: number;
  rounds: number;
  step_seconds: number;
  cache: boolean;
  cross_encoder: boolean;
  split: boolean;
  source: string;
  model: string;
  method: keyof typeof methods;
};
type TraceEvent = {
  kind: "start" | "step" | "done" | "error";
  title: string;
  detail: string;
  parts?: string[];
  info?: string;
  hits?: number[];
  points?: { text: string; id: number }[];
  usage: { input: number; output: number };
  searches: number;
  cache?: "hit" | "miss" | "off";
  cache_hits: number;
  retrieval_ms: number;
  timed_out?: boolean;
  elapsed: number;
  ms: number;
};
type Lane = { events: TraceEvent[]; failure?: string; stopped?: boolean };
type Session = {
  settings: Settings;
  traditional: Lane;
  agentic: Lane;
  decomposed: Lane;
  reviews?: Partial<Record<Mode, Review>>;
};
function finished(lane: Lane) {
  const last = lane.events.at(-1);
  return !!(
    lane.stopped ||
    lane.failure ||
    last?.kind === "done" ||
    last?.kind === "error"
  );
}

async function stream(
  revision: string,
  settings: Settings,
  mode: Mode,
  signal: AbortSignal,
  emit: (event: TraceEvent) => void,
) {
  const response = await fetch(
    "/api/compare?revision=" + encodeURIComponent(revision),
    {
      method: "POST",
      headers: { ...headers(), "Content-Type": "application/json" },
      body: JSON.stringify({ ...settings, mode }),
      signal,
    },
  );
  if (!response.ok || !response.body) {
    const message = (await response.json().catch(() => ({}))).detail;
    throw new Error(
      typeof message === "string"
        ? message
        : "Could not start the comparison. Check your settings.",
    );
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("Connection ended early. Run again to retry.");
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const event: TraceEvent = JSON.parse(line);
        emit(event);
        if (event.kind === "done" || event.kind === "error") return;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

type Shared = { idx: Index; open: (id: number) => void };

function Timeline({
  idx,
  open,
  lane,
  mode,
  clock,
  review,
}: Shared & {
  lane?: Lane;
  mode: Mode;
  clock: number;
  review?: Review;
}) {
  const agent = mode === "agentic";
  const split = mode === "decomposed";
  const Icon = agent ? Bot : split ? Split : Search;
  const title = agent
    ? "Agentic RAG"
    : split
      ? "Split questions"
      : "Traditional RAG";
  const events = lane?.events ?? [];
  const last = events.at(-1);
  const fault = lane?.failure || (last?.kind === "error" && last.detail);
  const done = last?.kind === "done";
  const active = lane && !finished(lane);
  const status = fault
    ? last?.timed_out
      ? "Timed out"
      : "Failed"
    : lane?.stopped
      ? "Stopped"
      : done
        ? last.points?.length
          ? "Complete"
          : "Inconclusive"
        : active
          ? "Running"
          : "Ready";
  const trail = events.filter((e) => e.kind === "step");
  const usage = last?.usage;
  const live = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const node = live.current;
    if (events.length <= 1) follow.current = true;
    if (node && follow.current) node.scrollTop = node.scrollHeight;
  }, [events.length]);
  function source(id: number, full = false) {
    const c = idx.chunks[id];
    return (
      <button
        key={id}
        type="button"
        className="trace-source"
        title={c.source + " · " + c.location}
        onClick={() => open(id)}
      >
        {full && <FileText />}#{number(id)}
        {full && (
          <span>
            {c.source} · {c.location}
          </span>
        )}
      </button>
    );
  }
  return (
    <section aria-label={title} className={"card rag-lane " + mode}>
      <div className="lane-heading">
        <div className="lane-mark">
          <Icon />
        </div>
        <div>
          <h2>{title}</h2>
          <small>
            {agent
              ? "Plans, searches and checks evidence"
              : split
                ? "One search per part, then check matches"
                : "One search and one answer"}
          </small>
        </div>
        <span
          className={"lane-badge " + status.toLowerCase().replace(" ", "-")}
          role="status"
        >
          <i />
          {status}
        </span>
      </div>
      <div className="lane-stats">
        <span>
          <Timer />
          {lane ? time(active ? clock : (last?.elapsed ?? 0)) : "—"}
        </span>
        <span>
          {last?.searches ?? 0} {last?.searches === 1 ? "search" : "searches"}
        </span>
        <span
          title={
            usage ? usage.input + " input · " + usage.output + " output" : ""
          }
        >
          {usage ? (usage.input + usage.output).toLocaleString() : 0} tokens
        </span>
      </div>
      {last && (
        <div className="lookup-stats">
          <span>Retrieval {last.retrieval_ms.toFixed(2)} ms</span>
          <span>
            {trail.some((e) => e.cache === "off")
              ? "Cache off"
              : last.searches
                ? last.cache_hits + " / " + last.searches + " cached"
                : "Awaiting search"}
          </span>
        </div>
      )}
      {!lane ? (
        <div className="lane-preview">
          {(agent
            ? ["Plan", "Search", "Verify", "Answer"]
            : split
              ? ["Split", "Search", "Check"]
              : ["Embed", "Search", "Answer"]
          ).map((label, i) => (
            <div key={label}>
              {i !== 0 && <ArrowRight />}
              <span>{label}</span>
            </div>
          ))}
          <p>
            {agent
              ? "If a fact is missing, the agent can switch tools and search again. Each claim is checked against its citation."
              : split
                ? "Search each part separately. Only weak results trigger an agent."
                : "The model answers from the first set of matches. Open a passage to see exactly what the search returned."}
          </p>
        </div>
      ) : (
        <>
          <div className="lane-answer" aria-live="polite">
            {fault ? (
              <p role="alert">
                <CircleAlert /> {last?.title && <b>{last.title} failed. </b>}
                {fault}
              </p>
            ) : lane.stopped ? (
              <p>Run stopped. Completed steps are still available.</p>
            ) : done ? (
              <>
                <b>
                  {last.points?.length ? "Answer" : "Insufficient evidence"}
                </b>
                {last.points?.map((p, i) => (
                  <p key={i}>
                    {p.text} {source(p.id)}
                  </p>
                ))}
                <small>{last.detail}</small>
                {last.points?.length ? (
                  <div className="trace-links">
                    {[...new Set(last.points.map((p) => p.id))].map((id) =>
                      source(id, true),
                    )}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="lane-now">
                <LoaderCircle />
                <div>
                  <b>{last?.kind === "start" ? last.title : "Working…"}</b>
                  {last?.kind === "start" && <p>{last.detail}</p>}
                </div>
              </div>
            )}
          </div>
          {review && (
            <div className="rag-review">
              <Result label="Parts answered" flags={review.covered} />
              <Result label="Cited points supported" flags={review.supported} />
            </div>
          )}
          <div className="trace-title">
            <b>Step history</b>
            <small>{trail.length} completed</small>
          </div>
          <div
            className={active ? "trace-list live" : "trace-list"}
            ref={live}
            tabIndex={0}
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }}
          >
            {trail.map((step, i) => (
              <div key={i} className="trace-step">
                <span className="trace-check">
                  <Check />
                </span>
                <div>
                  <div className="trace-name">
                    <b>
                      {i + 1}. {step.title}
                    </b>
                    <small>{time(step.ms)}</small>
                  </div>
                  <p>{step.detail}</p>
                  {step.info && (
                    <small>
                      {step.info}
                      {step.cache === "hit"
                        ? " · Cache hit"
                        : step.cache === "miss"
                          ? " · Cache miss"
                          : ""}
                    </small>
                  )}
                  {!!step.hits?.length && (
                    <div className="trace-links">
                      {[...new Set(step.hits)].map((id) => source(id))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {!trail.length && (
              <small>
                {active
                  ? "Waiting for the first step to finish…"
                  : "No completed steps."}
              </small>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export function Compare({
  idx,
  question,
  open,
}: Shared & { question: string }) {
  const [settings, edit] = useState<Settings>({
    question,
    source: "",
    model: idx.chat,
    k: 3,
    rounds: 3,
    step_seconds: 60,
    cache: false,
    cross_encoder: false,
    split: false,
    method: "hybrid",
  });
  const [session, setSession] = useState<Session>();
  const [clock, tick] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const [scoring, score] = useState(false);
  const [scoreError, report] = useState("");
  const visible = (session?.settings.split ?? settings.split) ? modes : pair;
  const running = !!session && visible.some((mode) => !finished(session[mode]));
  const parts = session?.decomposed.events.find((e) => e.parts)?.parts;
  async function assess() {
    if (!session || !parts || scoring || running) return;
    score(true);
    report("");
    try {
      const reviews: Partial<Record<Mode, Review>> = {};
      for (const mode of visible) {
        const last = session[mode].events.at(-1);
        if (last?.kind !== "done") continue;
        reviews[mode] = await api<Review>(
          "compare/assess",
          idx.revision,
          "POST",
          { model: session.settings.model, parts, points: last.points },
        );
      }
      setSession({ ...session, reviews });
    } catch (e) {
      report((e as Error).message);
    } finally {
      score(false);
    }
  }
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    const timer = setInterval(() => tick(performance.now() - start), 200);
    return () => clearInterval(timer);
  }, [running]);
  function update(patch: Partial<Settings>) {
    edit((s) => ({ ...s, ...patch }));
  }
  function run() {
    if (scoring || running || !settings.question.trim() || !idx.chunks.length)
      return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    tick(0);
    report("");
    setSession({
      settings,
      traditional: { events: [] },
      agentic: { events: [] },
      decomposed: { events: [] },
    });
    for (const mode of settings.split ? modes : pair) {
      function append(event?: TraceEvent, failure?: string) {
        if (ctrl.signal.aborted) return;
        setSession(
          (prev) =>
            prev && {
              ...prev,
              [mode]: {
                events: event
                  ? [...prev[mode].events, event]
                  : prev[mode].events,
                failure,
              },
            },
        );
      }
      stream(idx.revision, settings, mode, ctrl.signal, append).catch(
        (error: Error) => append(undefined, error.message),
      );
    }
  }
  function stop() {
    controller.current?.abort();
    setSession((prev) => {
      if (!prev) return prev;
      const next = { ...prev };
      for (const mode of visible)
        if (!finished(prev[mode]))
          next[mode] = { ...prev[mode], stopped: true };
      return next;
    });
  }
  return (
    <div className="compare-rag">
      <form
        className="card compare-form"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <div className="compare-question">
          <GitCompareArrows />
          <textarea
            rows={1}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                run();
              }
            }}
            aria-label="Comparison question"
            maxLength={1000}
            value={settings.question}
            disabled={running}
            onChange={(e) => update({ question: e.target.value })}
            placeholder="Ask both pipelines the same question…"
          />
          {running ? (
            <button
              key="stop"
              type="button"
              onClick={(event) => {
                event.preventDefault();
                stop();
              }}
              className="secondary"
            >
              <Square /> {settings.split ? "Stop all" : "Stop both"}
            </button>
          ) : (
            <button
              type="submit"
              className="primary"
              disabled={
                scoring || !settings.question.trim() || !idx.chunks.length
              }
            >
              <GitCompareArrows />{" "}
              {settings.split ? "Run all three" : "Run both"}
            </button>
          )}
        </div>
        <fieldset disabled={running}>
          <label>
            Local model
            <select
              aria-label="Local model"
              value={settings.model}
              onChange={(e) => update({ model: e.target.value })}
            >
              {idx.models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label>
            Sources
            <select
              aria-label="Sources"
              value={settings.source}
              onChange={(e) => update({ source: e.target.value })}
            >
              <option value="">All documents ({idx.sources.length})</option>
              {idx.sources.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Traditional search
            <select
              aria-label="Traditional search"
              value={settings.method}
              onChange={(e) =>
                update({ method: e.target.value as Settings["method"] })
              }
            >
              {Object.entries(methods).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Hits per search
            <select
              aria-label="Hits per search"
              value={settings.k}
              onChange={(e) => update({ k: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Agent search limit
            <select
              aria-label="Agent search limit"
              value={settings.rounds}
              onChange={(e) => update({ rounds: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </fieldset>
        <div className="split-control">
          <label>
            <input
              type="checkbox"
              checked={settings.split}
              disabled={running || scoring}
              onChange={(e) => {
                update({ split: e.target.checked });
                report("");
                setSession(undefined);
              }}
            />{" "}
            Include split questions
          </label>
          <Hint text="Each part uses the selected search method. A weak match triggers the agent with its own search limit. Confidence uses word overlap and vector similarity, not a guarantee of correctness." />
          <label className="cache-option">
            <input
              type="checkbox"
              disabled={running || scoring}
              checked={settings.cache}
              onChange={(e) => update({ cache: e.target.checked })}
            />
            Cache retrieval
          </label>
          <Hint text="Run the same question twice to reuse exact searches in each pipeline. This skips embedding and ranking on a hit. Answers and model checks always run again." />
          <label className="cache-option">
            <input
              type="checkbox"
              disabled={running || scoring}
              checked={settings.cross_encoder}
              onChange={(e) => update({ cross_encoder: e.target.checked })}
            />
            Cross-encoder
          </label>
          <Hint text="In each pipeline, MiniLM reads up to 20 matches alongside the search question. Hits per search controls how many to keep. Cache hits reuse the final ranks." />
          <label className="time-option">
            Step timeout
            <select
              aria-label="Step timeout"
              disabled={running || scoring}
              value={settings.step_seconds}
              onChange={(e) => update({ step_seconds: Number(e.target.value) })}
            >
              {[1, 2, 5, 10, 30, 60, 120].map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds} s
                </option>
              ))}
            </select>
          </label>
          <Hint text="If a step runs over this limit, its pipeline stops. Time waiting for Ollama counts. The other pipelines can still finish." />
        </div>
      </form>
      <div className="compare-note">
        {!idx.chunks.length ? (
          <p>Add documents in Knowledge base to start.</p>
        ) : session ? (
          <div>
            <b>{session.settings.question}</b>
            <div>
              <small>
                {session.settings.model} ·{" "}
                {session.settings.source || "All documents"} ·{" "}
                {methods[session.settings.method]} baseline · Top{" "}
                {session.settings.k} · Up to {session.settings.rounds} agent{" "}
                {session.settings.rounds === 1 ? "search" : "searches"} ·{" "}
                {session.settings.step_seconds} s per step · Cache{" "}
                {session.settings.cache ? "on" : "off"}
                {session.settings.cross_encoder && " · Cross-encoder"}
              </small>
            </div>
          </div>
        ) : idx.sources.includes("RAG_Fundamentals.md") ? (
          <button
            onClick={() =>
              update({
                k: 1,
                question:
                  "How does RAG reduce hallucinations, and what does MRR measure?",
              })
            }
          >
            Try a two-part question with one hit per search <ArrowRight />
          </button>
        ) : (
          <small>Both runs use the same local model and documents.</small>
        )}
        {session && !running && parts && (
          <button className="secondary" disabled={scoring} onClick={assess}>
            {scoring ? "Checking…" : "Check faithfulness"}
          </button>
        )}
        {session && !running && (
          <button
            className="secondary"
            onClick={() =>
              download("rag-comparison", { revision: idx.revision, ...session })
            }
          >
            <Download /> Export trace
          </button>
        )}
      </div>
      {scoreError && <p role="alert">{scoreError}</p>}
      {session?.reviews && (
        <p className="score-help">
          Local model estimates. Coverage counts answered parts. Faithfulness
          counts points supported by their cited passage. Review calls are
          excluded from run totals.
        </p>
      )}
      <div className={"rag-lanes" + (visible.length === 3 ? " triple" : "")}>
        {visible.map((mode) => (
          <Timeline
            key={mode}
            idx={idx}
            open={open}
            mode={mode}
            lane={session?.[mode]}
            review={session?.reviews?.[mode]}
            clock={clock}
          />
        ))}
      </div>
      <div className="compare-help">
        <Hint text="Both runs share Ollama. Time includes waiting for the model. Tokens include all local chat calls, including planning and verification. Model checks can miss mistakes." />
        <small>
          Local models only · Click a passage number to inspect the evidence.
          The agent uses indexed documents, table rows and imported web pages.
        </small>
      </div>
    </div>
  );
}
