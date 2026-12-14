import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  BookOpenText,
  Check,
  ChevronRight,
  Copy,
  FileText,
  Files,
  FolderOpen,
  ListFilter,
  LoaderCircle,
  LockKeyhole,
  MessagesSquare,
  Plus,
  ScanSearch,
  UploadCloud,
} from "lucide-react";
import { api, type Index, type Run } from "./core";
import { Hint, PDFPage } from "./Guide";
import { Modal } from "./Tools";
import "./ask.css";

type Point = {
  text: string;
  source: number;
  literal?: boolean;
  supported?: boolean | null;
};
type Reply = Run & {
  points: Point[];
  table_rows?: { source: number; cells: [string, string][] }[];
  flagged: Point[];
  state: "answered" | "unknown" | "unavailable";
};

function Answer({
  idx,
  reply,
  inspect,
}: {
  idx: Index;
  reply: Reply;
  inspect: (r: Run) => void;
}) {
  const [id, open] = useState<number | null>(null);
  const [copied, copy] = useState("");
  const refs = reply.points.length
    ? Array.from(new Set(reply.points.map((p) => p.source)))
    : reply.hits.slice(0, 3).map((_, i) => i + 1);
  const chunk = id !== null ? idx.chunks[id] : null;
  function point(p: Point) {
    const c = idx.chunks[reply.hits[p.source - 1]];
    return (
      <>
        {p.text}{" "}
        <button
          className="cite"
          aria-label={
            "Read source " + p.source + ", " + c.source + ", " + c.location
          }
          onClick={() => open(c.id)}
        >
          [{p.source}]
        </button>
      </>
    );
  }
  async function copyText() {
    const footnotes = refs.map((n) => {
      const c = idx.chunks[reply.hits[n - 1]];
      return "[" + n + "] " + c.source + " · " + c.location;
    });
    try {
      await navigator.clipboard.writeText(
        [reply.answer, ...footnotes].join("\n"),
      );
      copy("Copied");
    } catch {
      copy("Select the answer to copy it.");
    }
    setTimeout(() => copy(""), 2000);
  }
  return (
    <div className="reading">
      <div className="row author">
        <img src="/logo.svg" alt="" />{" "}
        {reply.state === "answered"
          ? "Answer"
          : reply.state === "unknown"
            ? "More evidence needed"
            : "Related passages"}
      </div>
      {reply.points.length ? (
        <>
          <p>{point(reply.points[0])}</p>
          {reply.points.length > 1 && (
            <ul>
              {reply.points.slice(1).map((p, i) => (
                <li key={i}>{point(p)}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p>{reply.answer}</p>
      )}
      {reply.points.length > 0 && (
        <small className="review-line">
          {reply.generator} ·{" "}
          {reply.points[0].literal
            ? "Read directly from the coverage column"
            : reply.points.every((p) => p.supported)
              ? "Local review found support for each point"
              : "Some claims could not be reviewed"}{" "}
          <Hint text="A second local model call checks each point against its cited passage. Review important details yourself." />
        </small>
      )}
      {!!reply.flagged?.length && (
        <details className="flagged">
          <summary>
            {reply.flagged.length} possible unsupported{" "}
            {reply.flagged.length === 1 ? "claim" : "claims"} withheld
          </summary>
          <p>
            These statements failed the local review. Check the source before
            using them.
          </p>
          {reply.flagged.map((p, i) => (
            <p key={i}>
              <mark>{point(p)}</mark>
            </p>
          ))}
        </details>
      )}
      {reply.table_rows?.map((row) => (
        <div className="evidence-table" key={row.source}>
          <button
            className="link"
            onClick={() => open(reply.hits[row.source - 1])}
          >
            Table values [{row.source}] <ArrowUpRight />
          </button>
          <dl>
            {row.cells.map(([name, value], i) => (
              <div key={i}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      {!!refs.length && (
        <div className="references">
          <small>{reply.points.length ? "Sources" : "Closest matches"}</small>
          {refs.map((n) => {
            const c = idx.chunks[reply.hits[n - 1]];
            return (
              <button key={n} onClick={() => open(c.id)}>
                <span className="refnum">{n}</span>
                <FileText />
                <b>{c.source}</b>
                <span>{c.location}</span>
                <ChevronRight />
              </button>
            );
          })}
        </div>
      )}
      <div className="row wrap answer-actions">
        <Hint text="See the exact search results, scores and model input for this answer in RAG Explorer.">
          <button onClick={() => inspect(reply)}>
            <ScanSearch />
            Inspect in RAG Explorer
          </button>
        </Hint>
        <button aria-label="Copy answer and sources" onClick={copyText}>
          {copied === "Copied" ? <Check /> : <Copy />}
          {copied}
        </button>
      </div>
      {chunk && (
        <Modal title="Source passage" close={() => open(null)}>
          <div className="stack source-view">
            <div>
              <h3>{chunk.source}</h3>
              <small>{chunk.location}</small>
            </div>
            <p>{chunk.text}</p>
            {chunk.location.startsWith("Page ") &&
              idx.metadata.find((m) => m.name === chunk.source)?.pdf && (
                <PDFPage idx={idx} id={chunk.id} />
              )}
          </div>
        </Modal>
      )}
    </div>
  );
}

export function Ask({
  idx,
  active,
  upload,
  manage,
  inspect,
  busy,
  initialSource,
}: {
  idx: Index;
  active: boolean;
  upload: (files: FileList) => void;
  manage: () => void;
  inspect: (run: Run) => void;
  busy: string;
  initialSource: string;
}) {
  const [source, scope] = useState(
    idx.sources.includes(initialSource) ? initialSource : "",
  );
  const [replies, save] = useState<Reply[]>([]);
  const [input, edit] = useState("");
  const [model, setModel] = useState(idx.chat);
  const [pending, wait] = useState("");
  const [error, fail] = useState("");
  const [files, expand] = useState(false);
  const selectedFile = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const locked = !!pending || !!busy;
  const started = !!replies.length || !!pending;
  const demo =
    !source &&
    idx.sources.includes("RAG_Fundamentals.md") &&
    idx.sources.length === 5;
  const ready = !!idx.chunks.length;
  useEffect(() => {
    if (active && started) latest.current?.scrollIntoView({ block: "start" });
  }, [active, pending, replies, started]);
  function start() {
    save([]);
    edit("");
    fail("");
    expand(false);
    box.current?.focus();
  }
  function select(name: string) {
    if (source !== name) {
      scope(name);
      start();
    }
    expand(false);
  }
  async function send(raw: string) {
    const question = raw.trim();
    if (!question || locked || !ready) return;
    wait(question);
    fail("");
    edit("");
    expand(false);
    try {
      const reply = await api<Reply>("ask", idx.revision, "POST", {
        question,
        source,
        model,
        previous: replies.slice(-3).map((r) => r.request.question),
      });
      save((old) => [...old, reply]);
    } catch (e) {
      fail((e as Error).message);
      edit(question);
    } finally {
      wait("");
    }
  }
  function add(list: FileList | null) {
    if (!list?.length || locked) return;
    if (
      started &&
      !confirm("Adding documents will start a new chat. Continue?")
    )
      return;
    upload(list);
  }
  return (
    <div className="desk">
      <aside className={"shelf card" + (files ? " expanded" : "")}>
        <div className="row">
          <h2>Documents</h2>
          <span className="badge">{idx.sources.length}</span>
          <Hint text="Choose a file to search only that document. Switching files or changing this collection starts a fresh chat." />
          <button
            className="icon ml mobile-scope"
            aria-label="Choose documents"
            aria-expanded={files}
            onClick={() => expand(!files)}
          >
            <ListFilter />
          </button>
        </div>
        <button
          className="secondary upload-ask"
          disabled={locked}
          onClick={() => picker.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            add(e.dataTransfer.files);
          }}
        >
          <UploadCloud />
          Upload files
        </button>
        {active && (
          <input
            type="file"
            multiple
            hidden
            ref={picker}
            accept=".docx,.xlsx,.pptx,.md,.txt,.csv,.json,.jsonl,.db,.sqlite,.sqlite3,.pdf"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
        )}
        <div className="scope-files">
          {ready && (
            <button
              disabled={locked}
              ref={!source ? selectedFile : undefined}
              aria-pressed={!source}
              onClick={() => select("")}
            >
              <Files />
              All documents{!source && <Check className="ml" />}
            </button>
          )}
          {idx.sources.map((s) => (
            <button
              key={s}
              title={s}
              disabled={locked}
              ref={s === source ? selectedFile : undefined}
              aria-pressed={s === source}
              onClick={() => select(s)}
            >
              <FileText />
              <span>{s}</span>
              {source === s && <Check className="ml" />}
            </button>
          ))}
          {!ready && (
            <small>
              Upload PDFs, Word files, spreadsheets or text up to 10 MiB each.
            </small>
          )}
          <button className="manage" disabled={locked} onClick={manage}>
            <FolderOpen />
            Manage documents
            <ArrowUpRight className="ml" />
          </button>
        </div>
      </aside>
      <section className={"conversation" + (started ? " started" : "")}>
        <div className="row chat-head">
          <h1>Ask Documents</h1>
          <Hint text="Ask follow-ups in this tab. A new chat clears the conversation and keeps your files." />
          <button
            className="secondary ml"
            disabled={locked || (!started && !input && !error)}
            onClick={start}
          >
            <Plus />
            New chat
          </button>
        </div>
        {busy && (
          <div className="progress" role="status">
            <LoaderCircle />
            {busy}
          </div>
        )}
        <div
          className="stream"
          role="log"
          aria-label="Conversation"
          aria-live="polite"
        >
          {!started && (
            <div className="welcome">
              <div className="book-symbol">
                <BookOpenText />
              </div>
              <h2>
                {ready
                  ? "What would you like to know?"
                  : "Start with a document"}
              </h2>
              <p>
                {!ready
                  ? "Upload a file to ask your first question."
                  : demo
                    ? "Explore the sample guides or upload your own files."
                    : "Ask in plain language. Open a citation to check the original wording."}
              </p>
              {!ready && (
                <button
                  className="primary"
                  disabled={locked}
                  onClick={() => picker.current?.click()}
                >
                  <UploadCloud />
                  Choose files
                </button>
              )}
            </div>
          )}
          {replies.map((reply, i) => (
            <div
              key={i}
              ref={!pending && i === replies.length - 1 ? latest : null}
              className="turn"
            >
              <p className="user-message">{reply.request.question}</p>
              <Answer idx={idx} reply={reply} inspect={inspect} />
            </div>
          ))}
          {pending && (
            <div ref={latest} className="turn">
              <p className="user-message">{pending}</p>
              <div className="progress" role="status">
                <LoaderCircle />
                Reading the selected documents…
              </div>
            </div>
          )}
        </div>
        {ready && (
          <div className="composer-area">
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
            >
              <textarea
                ref={box}
                rows={2}
                aria-label="Ask a question"
                maxLength={1000}
                value={input}
                disabled={locked}
                placeholder={
                  started
                    ? "Ask a follow-up…"
                    : "Ask a question about your documents…"
                }
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                onChange={(e) => edit(e.target.value)}
              />
              <div className="row">
                <button
                  className="scope-display"
                  disabled={locked}
                  type="button"
                  onClick={() => {
                    expand(true);
                    requestAnimationFrame(() => selectedFile.current?.focus());
                  }}
                >
                  {source ? <FileText /> : <Files />}
                  <span>{source || "All documents"}</span>
                </button>
                <select
                  className="ask-model ml"
                  aria-label="Local answer model"
                  value={model}
                  disabled={locked}
                  onChange={(e) => setModel(e.target.value)}
                >
                  {idx.models.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
                <button
                  className="primary submit-ask"
                  aria-label="Send question"
                  disabled={locked || !input.trim()}
                >
                  <ArrowUp />
                </button>
              </div>
            </form>
            {!started && demo && (
              <div className="suggestions">
                {[idx.golden[0], idx.golden[2], idx.golden[6]].map((g) => (
                  <button
                    key={g.question}
                    disabled={locked}
                    onClick={() => send(g.question)}
                  >
                    <MessagesSquare />
                    {g.question}
                  </button>
                ))}
              </div>
            )}
            <small className="privacy">
              <LockKeyhole />
              Local chat · Verify important details in the sources.
            </small>
          </div>
        )}
      </section>
    </div>
  );
}
