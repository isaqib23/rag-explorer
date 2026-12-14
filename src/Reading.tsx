import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Trash2,
  X,
  ChevronRight,
  LoaderCircle,
} from "lucide-react";
import { Modal } from "./Tools";
import { api, headers, type Index, type Chunk } from "./core";
import type { Reply } from "./Ask";

export function Reader({
  idx,
  source,
  initial,
  close,
}: {
  idx: Index;
  source: string;
  initial: number;
  close: () => void;
}) {
  const [page, set] = useState(initial);
  const [count, total] = useState(0);
  const [url, show] = useState("");
  const [err, fail] = useState("");
  const position = idx.sources.indexOf(source);
  useEffect(() => {
    const controller = new AbortController();
    let path = "";
    show("");
    fail("");
    fetch(
      "/api/reader/" +
        position +
        "?revision=" +
        idx.revision +
        "&number=" +
        page,
      { headers: headers(), signal: controller.signal },
    )
      .then(async (r) => {
        if (!r.ok) throw Error((await r.json()).detail);
        const blob = await r.blob();
        if (!controller.signal.aborted) {
          total(Number(r.headers.get("X-Page-Count")));
          path = URL.createObjectURL(blob);
          show(path);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => {
      controller.abort();
      if (path) URL.revokeObjectURL(path);
    };
  }, [position, page, idx]);
  return (
    <aside className="reader card">
      <div className="row">
        <b>{source}</b>
        <button className="icon ml" aria-label="Close reader" onClick={close}>
          <X />
        </button>
      </div>
      <div className="row paging">
        <button
          className="icon"
          aria-label="Previous PDF page"
          disabled={page === 1}
          onClick={() => set(page - 1)}
        >
          <ArrowLeft />
        </button>
        <span>
          Page {page} of {count || "…"}
        </span>
        <button
          className="icon"
          aria-label="Next PDF page"
          disabled={page >= count}
          onClick={() => set(page + 1)}
        >
          <ArrowRight />
        </button>
      </div>
      <div className="paper" key={page}>
        {err ? (
          <p role="alert">{err}</p>
        ) : url ? (
          <a href={url} target="_blank" rel="noreferrer">
            <img src={url} alt={"Page " + page + " of " + source} />
          </a>
        ) : (
          <span role="status">Rendering…</span>
        )}
      </div>
    </aside>
  );
}

type Thread = {
  id: string;
  revision: string;
  title: string;
  source: string;
  updated: number;
};
export function Archive({
  idx,
  close,
  resume,
  removed,
}: {
  idx: Index;
  close: () => void;
  resume: (id: string, source: string, replies: Reply[]) => void;
  removed: (id: string) => void;
}) {
  const [list, load] = useState<Thread[]>();
  const [old, read] = useState<Reply[]>();
  const [err, fail] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    api<Thread[]>("chats")
      .then(load)
      .catch((e) => fail(e.message));
  }, []);
  async function choose(t: Thread, del = false) {
    if (
      del &&
      !confirm(
        "Delete this saved conversation? Your documents will stay in the workspace.",
      )
    )
      return;
    fail("");
    wait(true);
    try {
      if (del) {
        await api("chats/" + t.id, undefined, "DELETE");
        load(list?.filter((x) => x.id !== t.id));
        removed(t.id);
      } else {
        const turns = await api<Reply[]>("chats/" + t.id);
        if (t.revision === idx.revision) resume(t.id, t.source, turns);
        else read(turns);
      }
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title="Saved chats" close={close}>
      <div className="stack">
        {err && <p role="alert">{err}</p>}
        {old ? (
          <>
            <button className="link" onClick={() => read(undefined)}>
              Back to saved chats
            </button>
            <small>
              The documents have changed. This transcript is read-only. Its
              source numbers refer to an earlier index.
            </small>
            {old.map((r, i) => (
              <div key={i}>
                <b>{r.request.question}</b>
                <p>{r.answer}</p>
              </div>
            ))}
          </>
        ) : (
          <>
            <p>
              Conversations are saved in this workspace. Delete any chat you no
              longer need.
            </p>
            {!list && !err && <small>Loading…</small>}
            {list?.length === 0 && (
              <small>Your first question starts a saved chat.</small>
            )}
            {list?.map((t) => (
              <div key={t.id} className="row saved-chat">
                <button
                  className="list-item"
                  disabled={busy}
                  onClick={() => choose(t)}
                >
                  <b>{t.title}</b>
                  <small>
                    {t.source || "All documents"} ·{" "}
                    {new Date(t.updated).toLocaleString()}
                    {t.revision !== idx.revision ? " · Archived" : ""}
                  </small>
                </button>
                <button
                  className="icon"
                  aria-label={"Delete chat " + t.title}
                  disabled={busy}
                  onClick={() => choose(t, true)}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </Modal>
  );
}

export function CompareDocs({
  idx,
  source,
  model,
  render,
  close,
}: {
  idx: Index;
  source: string;
  model: string;
  render: (r: Reply) => ReactNode;
  close: () => void;
}) {
  const [names, select] = useState([
    source || idx.sources[0],
    idx.sources.find((n) => n !== (source || idx.sources[0]))!,
  ]);
  const [q, edit] = useState("");
  const [results, put] = useState<Reply[]>([]);
  const [err, fail] = useState("");
  const [busy, wait] = useState(false);
  async function run() {
    fail("");
    wait(true);
    put([]);
    try {
      const pair = await Promise.all(
        names.map((name) =>
          api<Reply>("ask", idx.revision, "POST", {
            source: name,
            model,
            question: q.trim() || "Summarize this document and its key terms.",
            summary: !q.trim(),
          }),
        ),
      );
      put(pair);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="card pad stack side-compare">
      <div className="row">
        <h2>Compare documents</h2>
        <button
          className="icon ml"
          aria-label="Close comparison"
          onClick={close}
        >
          <X />
        </button>
      </div>
      <p>
        Ask the same question of two sources, or leave it blank for two
        summaries. Comparisons are temporary.
      </p>
      <div className="pair">
        {names.map((name, i) => (
          <label key={i}>
            Document {i + 1}
            <select
              aria-label={"Document " + (i + 1)}
              value={name}
              disabled={busy}
              onChange={(e) => {
                select(names.map((s, j) => (j === i ? e.target.value : s)));
                put([]);
              }}
            >
              {idx.sources.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input
          maxLength={1000}
          disabled={busy}
          aria-label="Comparison question"
          value={q}
          onChange={(e) => {
            edit(e.target.value);
            put([]);
          }}
          placeholder="Which limits and exceptions apply?"
        />
        <button className="primary" disabled={busy || names[0] === names[1]}>
          Compare <ChevronRight />
        </button>
      </form>
      {names[0] === names[1] && <small>Choose two different documents.</small>}
      {busy && (
        <span className="progress" role="status">
          <LoaderCircle />
          Checking each document separately…
        </span>
      )}
      {err && <p role="alert">{err}</p>}
      <div className="pair">
        {results.map((r, i) => (
          <div key={i}>
            <h3>{names[i]}</h3>
            {render(r)}
          </div>
        ))}
      </div>
    </section>
  );
}

export function suggestions(chunks: Chunk[], source: string) {
  const text = chunks
    .filter((c) => c.source === source)
    .map((c) => c.text)
    .join(" ");
  const ideas = [];
  if (/coverage|copay|annual limit/i.test(text))
    ideas.push("Which services have a copay or an annual limit?");
  if (/deadline|expires|effective date|due date/i.test(text))
    ideas.push("Which dates should I remember?");
  if (/exclu|except|limitation/i.test(text))
    ideas.push("What are the main exclusions?");
  if (/total|price|fees|payments/i.test(text))
    ideas.push("What costs are listed?");
  if (/requirements?|must/i.test(text)) ideas.push("What do I need to do?");
  return ideas.slice(0, 3);
}
