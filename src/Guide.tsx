import { useEffect, useRef, useState, useId, type ReactNode } from "react";
import {
  CircleHelp,
  Layers,
  LogOut,
  Plus,
  ArrowRight,
  Trash2,
  Eye,
  CheckCircle2,
  TriangleAlert,
} from "lucide-react";
import {
  api,
  headers,
  number,
  time,
  workspace,
  type Index,
  type Run,
  type Options,
} from "./core";

export function Hint({
  text,
  children,
}: {
  text: string;
  children?: ReactNode;
}) {
  const id = useId();
  const [pos, set] = useState<{ top: number; left: number } | null>(null);
  const root = useRef<HTMLSpanElement>(null);
  const hide = () => set(null);
  function show() {
    const r = root.current!.getBoundingClientRect();
    set({
      left: Math.max(
        10,
        Math.min(innerWidth - 276, r.left + r.width / 2 - 133),
      ),
      top:
        r.bottom > innerHeight - 120 ? Math.max(10, r.top - 105) : r.bottom + 9,
    });
  }
  useEffect(() => {
    if (!pos) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        hide();
      }
    };
    window.addEventListener("keydown", escape);
    window.addEventListener("scroll", hide, true);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("scroll", hide, true);
    };
  }, [pos]);
  return (
    <span
      ref={root}
      className={"tip " + (children ? "wrap-tip" : "")}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onClick={children ? hide : undefined}
    >
      {children ?? (
        <button
          type="button"
          className="tip-button"
          onClick={show}
          aria-describedby={id}
          aria-label="Explain this setting"
        >
          <CircleHelp />
        </button>
      )}
      <span
        id={id}
        role="tooltip"
        className="hint"
        style={pos ?? { display: "none" }}
      >
        {text}
      </span>
    </span>
  );
}

const paths: Record<string, [string, string]> = {
  direct: ["Standard search", "Rank the passages once using the method above."],
  split: [
    "Split question",
    "Search each part separately. Choose Cross-encoder below to rerank up to 20 matches per part. Top K is shared across all parts.",
  ],
  corrective: [
    "Corrective search",
    "Retry with hybrid scoring when the first result is weak or lacks shared terms.",
  ],
  multi: [
    "Multi-hop search",
    "Use distinctive terms in the first result to find related passages in a second search.",
  ],
  graph: [
    "Graph search",
    "Follow links between passages that share distinctive words. See the links in the answer trace.",
  ],
  agent: [
    "Local agent",
    "Ask Ollama whether to run one follow-up search based on the first results.",
  ],
};
export function Advanced({
  idx,
  opts,
  set,
}: {
  idx: Index;
  opts: Options;
  set: (v: Options) => void;
}) {
  const tags = Array.from(
    new Set(idx.metadata.map((d) => d.tag).filter(Boolean)),
  );
  const patch = (v: Partial<Options>) => set({ ...opts, ...v });
  return (
    <details className="advanced">
      <summary>Filters & advanced search</summary>
      <div className="stack">
        <label>
          Look in
          <select
            value={opts.source}
            onChange={(e) => patch({ source: e.target.value })}
          >
            <option value="">All documents</option>
            {idx.sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <div className="form-grid">
          <label>
            Tag
            <select
              value={opts.tag}
              onChange={(e) => patch({ tag: e.target.value })}
            >
              <option value="">Any tag</option>
              {tags.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Added since
            <input
              type="date"
              value={opts.since}
              onChange={(e) => patch({ since: e.target.value })}
            />
          </label>
        </div>
        <div>
          <div className="row">
            <b>Minimum similarity</b>
            <Hint text="A higher value rejects more passages. This cosine cutoff applies to every method. It is not a probability." />
            <b className="ml">
              {opts.minimum ? opts.minimum.toFixed(2) : "Off"}
            </b>
          </div>
          <input
            aria-label="Minimum similarity"
            type="range"
            min="0"
            max="1"
            step=".05"
            value={opts.minimum}
            onChange={(e) => patch({ minimum: +e.target.value })}
          />
        </div>
        <label>
          Search strategy
          <select
            value={opts.path}
            onChange={(e) => patch({ path: e.target.value })}
          >
            {Object.entries(paths).map(([id, [title]]) => (
              <option value={id} key={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <small>{paths[opts.path][1]}</small>
        <label>
          Rerank results
          <select
            value={String(opts.rerank)}
            onChange={(e) =>
              patch({
                rerank:
                  e.target.value === "cross"
                    ? "cross"
                    : e.target.value === "true",
              })
            }
          >
            <option value="false">Off</option>
            <option value="cross">Cross-encoder · MiniLM</option>
            <option value="true">
              Second embedding ·{" "}
              {idx.config.model === "embeddinggemma"
                ? "all-minilm"
                : "embeddinggemma"}
            </option>
          </select>
        </label>
        <small>
          {opts.rerank === true
            ? "A second Ollama embedding model scores the question and passages separately."
            : "The local cross-encoder reads each of the best 20 passages with your question. Top K sets how many reach the answer."}
        </small>
        {(
          [
            [
              "rewrite",
              "Rewrite my question",
              "Ollama rewrites the question to improve search. The original is used for the answer.",
            ],
            [
              "parent",
              "Include surrounding text",
              "Add up to 60 words before and after each match from its parent section.",
            ],
            [
              "mask",
              "Mask contact details",
              "Hide likely emails and long phone numbers in the answer prompt. The local index and retrieved chunks retain their original text.",
            ],
          ] as const
        ).map(([key, label, help]) => (
          <div className="row" key={key}>
            <label className="row">
              <input
                type="checkbox"
                checked={opts[key]}
                onChange={(e) => patch({ [key]: e.target.checked })}
              />
              {label}
            </label>
            <Hint text={help} />
          </div>
        ))}
      </div>
    </details>
  );
}

export function Workspace({
  idx,
  onChange,
}: {
  idx: Index;
  onChange: (d: Index) => void;
}) {
  const [name, set] = useState("");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [starter, sample] = useState(false);
  async function select(action: string, id = "") {
    wait(true);
    fail("");
    const old = workspace();
    try {
      if (action === "delete") {
        if (
          !confirm(
            "Permanently delete this workspace, its documents and saved experiments?",
          )
        )
          return;
        await api("workspaces", idx.revision, "DELETE");
      }
      if (action !== "new") workspace(id);
      const d =
        action === "new"
          ? await api<Index>("workspaces", undefined, "POST", { name, starter })
          : await api<Index>("index");
      workspace(d.workspace);
      onChange(d);
    } catch (e) {
      workspace(old);
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="stack">
      <small>
        Each workspace keeps its own documents, search index and experiments in{" "}
        {idx.storage}.
      </small>
      {idx.spaces.map((s) => (
        <button
          key={s.id}
          className="space-row"
          disabled={busy || s.id === idx.workspace}
          onClick={() => select("switch", s.id)}
        >
          <Layers />
          {s.name}
          {s.id === idx.workspace ? (
            <CheckCircle2 className="ml" />
          ) : (
            <ArrowRight className="ml" />
          )}
        </button>
      ))}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          select("new");
        }}
      >
        <label>
          New workspace
          <input
            placeholder="e.g. Product handbook"
            maxLength={48}
            required
            value={name}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={starter}
            onChange={(e) => sample(e.target.checked)}
          />
          Include sample documents
        </label>
        <button className="primary" disabled={busy || !name.trim()}>
          <Plus />
          Create workspace
        </button>
      </form>
      {idx.spaces.length > 1 && (
        <button
          className="danger"
          disabled={busy}
          onClick={() => select("delete")}
        >
          <Trash2 />
          Delete current workspace
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function Account({ idx }: { idx: Index }) {
  const [mode, change] = useState(idx.user ? "logout" : "register");
  const [name, user] = useState("");
  const [password, pw] = useState("");
  const [error, fail] = useState("");
  const [status, stats] = useState<{
    counts: Record<string, number>;
    bytes: number;
  }>();
  useEffect(() => {
    api<{ counts: Record<string, number>; bytes: number }>("status")
      .then(stats)
      .catch(() => {});
  }, []);
  async function submit() {
    try {
      if (
        mode === "login" &&
        !confirm(
          "Sign in to another account? Register first if you want to keep this guest collection.",
        )
      )
        return;
      await api("account", undefined, "POST", { action: mode, name, password });
      workspace("");
      location.reload();
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {idx.user ? (
        <>
          <p>
            Signed in as <b>{idx.user}</b>
          </p>
          <button className="secondary">
            <LogOut />
            Sign out
          </button>
        </>
      ) : (
        <>
          <p>
            Guest access is tied to this browser cookie for 30 days. Create a
            local account to keep these workspaces and reopen them on another
            browser.
          </p>
          <label>
            Username
            <input
              required
              autoComplete="username"
              value={name}
              onChange={(e) => user(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              required
              placeholder="At least 10 characters"
              type="password"
              minLength={10}
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              value={password}
              onChange={(e) => pw(e.target.value)}
            />
          </label>
          <button className="primary">
            {mode === "login" ? "Sign in" : "Create account"}
          </button>
          <button
            type="button"
            className="link"
            onClick={() => change(mode === "login" ? "register" : "login")}
          >
            {mode === "login"
              ? "Create a new account"
              : "Already registered? Sign in"}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>Service activity</summary>
        <p>
          {idx.storage} · {((status?.bytes ?? 0) / 1048576).toFixed(2)} MiB of
          vectors
        </p>
        <small>HTTP responses across the service since startup</small>
        {Object.entries(status?.counts ?? {}).map(([code, count]) => (
          <p key={code}>
            HTTP {code} · {count}
          </p>
        ))}
      </details>
    </form>
  );
}

export function Trace({
  run,
  open,
  revision,
}: {
  run: Run;
  open: (id: number) => void;
  revision: string;
}) {
  const [judged, show] = useState<{ verdict: string }[]>([]);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  async function audit() {
    fail("");
    wait(true);
    try {
      show(
        await api("audit", revision, "POST", {
          answer: run.answer,
          hits: run.hits,
          parent: run.request.parent,
          mask: run.request.mask,
        }),
      );
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const times = { ...run.timings, Answer: run.generation_ms };
  const total = Object.values(times).reduce((a, b) => a + b, 0);
  return (
    <div className="stack">
      <h3>What happened?</h3>
      <div className="diagnosis">
        {[...run.steps, ...run.notes].map((s, i) => (
          <p key={i}>{s}</p>
        ))}
      </div>
      {run.request.rewrite && !run.parts && (
        <p>Search text · {run.rewritten}</p>
      )}
      {run.split_usage && run.split_usage.input > 0 && (
        <small>
          Local question splitting · {run.split_usage.input} input tokens ·{" "}
          {run.split_usage.output} output tokens
        </small>
      )}
      {run.parts?.map((part) => (
        <section key={part.question} className="stack">
          <h3>{part.question}</h3>
          {run.request.rewrite && <small>Search text · {part.rewritten}</small>}
          {part.reranking && (
            <small>
              MiniLM scored {part.reranking.candidates.length} candidates in{" "}
              {time(part.reranking.ms)}. Original rank → new rank
            </small>
          )}
          {part.hits.length ? (
            part.hits.map((id, i) => (
              <button key={id} className="link" onClick={() => open(id)}>
                #{number(id)} ·{" "}
                {part.reranking && (
                  <>{part.reranking.candidates.indexOf(id) + 1} → </>
                )}
                {i + 1} {part.kept.includes(id) && "· Kept"}
              </button>
            ))
          ) : (
            <mark>No matching passage</mark>
          )}
        </section>
      ))}
      {run.reranking && (
        <details className="advanced">
          <summary>
            Cross-encoder · {run.reranking.candidates.length} scored ·{" "}
            {run.hits.length} kept
          </summary>
          <p>Original rank → new rank. Scores show relative relevance.</p>
          <div className="stack">
            {run.reranking.ranked.map((id, rank) => {
              const before = run.reranking!.candidates.indexOf(id);
              return (
                <button className="link" key={id} onClick={() => open(id)}>
                  #{number(id)} · {before + 1} → {rank + 1} ·{" "}
                  {run.reranking!.scores[before].toFixed(4)}{" "}
                  {run.hits.includes(id) && "· Kept"}
                </button>
              );
            })}
          </div>
        </details>
      )}
      {run.edges.map((e, i) => (
        <button className="link" key={i} onClick={() => open(e.target)}>
          #{number(e.source)} → {e.term} → #{number(e.target)}
        </button>
      ))}
      <h3>Time by stage</h3>
      {Object.entries(times).map(([label, t]) => (
        <div className="timing" key={label}>
          {label}
          <div>
            <i style={{ width: (100 * t) / (total || 1) + "%" }} />
          </div>
          {time(t)}
        </div>
      ))}
      <small>
        Answer model · {run.generator} · {run.usage.input} input tokens ·{" "}
        {run.usage.output} output tokens ·{" "}
        {run.request.groq ? "estimated $" + run.cost.toFixed(6) : "local"}
      </small>
      {run.checks.length > 0 && (
        <>
          <h3>Check each claim</h3>
          <small>
            This check flags missing citations and compares wording with cited
            text. Review the meaning yourself.
          </small>
          <button className="secondary" disabled={busy} onClick={audit}>
            {busy ? "Checking claims…" : "Verify citations with local model"}
          </button>
          {error && <small role="alert">{error}</small>}
          {!!judged.length && (
            <small>
              Each estimate uses only the cited passages. Model judgments can be
              wrong.
            </small>
          )}
          {run.checks.map((c, i) => (
            <div key={i}>
              <b className="row">
                {c.status === "Text match" ? (
                  <CheckCircle2 />
                ) : (
                  <TriangleAlert />
                )}
                {c.status} · {Math.round(c.overlap * 100)}% word overlap
              </b>
              <p>
                {(
                  judged[i]
                    ? judged[i].verdict !== "Likely supported"
                    : c.status !== "Text match"
                ) ? (
                  <mark className="claim-review">{c.claim}</mark>
                ) : (
                  c.claim
                )}
              </p>
              {judged[i] && (
                <b
                  className={
                    judged[i].verdict === "Likely supported" ? "" : "danger"
                  }
                >
                  {judged[i].verdict}
                </b>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export function PDFPage({ idx, id }: { idx: Index; id: number }) {
  const [url, set] = useState("");
  const [error, fail] = useState("");
  const [loaded, load] = useState(false);
  const [count, mark] = useState(0);
  useEffect(() => {
    if (!loaded) return;
    const controller = new AbortController();
    let path = "";
    fetch("/api/page/" + id + "?revision=" + idx.revision, {
      headers: headers(),
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error((await r.json()).detail);
        mark(Number(r.headers.get("X-Matched-Words")));
        const blob = await r.blob();
        if (!controller.signal.aborted) {
          path = URL.createObjectURL(blob);
          set(path);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => {
      controller.abort();
      if (path) URL.revokeObjectURL(path);
    };
  }, [loaded, id, idx]);
  if (!loaded)
    return (
      <button className="secondary" onClick={() => load(true)}>
        <Eye />
        View original PDF page
      </button>
    );
  return error ? (
    <small>{error}</small>
  ) : url ? (
    <div>
      <small>
        {count
          ? count + " matching words highlighted. Click the page to enlarge."
          : "No exact page alignment. Check the passage manually."}
      </small>
      <a href={url} target="_blank" rel="noreferrer">
        <img
          className="pdf-page"
          src={url}
          alt="Original PDF page with matched text highlighted"
        />
      </a>
    </div>
  ) : (
    <small>Rendering page…</small>
  );
}
