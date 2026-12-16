export type Config = {
  size: number;
  overlap: number;
  model: string;
  strategy: string;
  contextual: boolean;
};
export type Chunk = {
  id: number;
  source: string;
  text: string;
  location: string;
  start: number;
  end: number;
};
export type Gold = { question: string; evidence: string[] };
export type Index = {
  revision: string;
  config: Config;
  chunks: Chunk[];
  sources: string[];
  workspace: string;
  spaces: { id: string; name: string }[];
  storage: string;
  signature: string;
  user: string | null;
  chat: string;
  models: string[];
  reused: number;
  metadata: { name: string; tag: string; added: string; pdf: boolean }[];
  dimensions: number;
  xy: number[][];
  golden: Gold[];
  groq: string | null;
  elapsed: number;
};
export const methods = {
  cosine: "Cosine similarity",
  bm25: "BM25",
  hybrid: "Hybrid (RRF)",
};
export type Options = {
  k: number;
  method: keyof typeof methods;
  groq: boolean;
  local: boolean;
  path: string;
  rewrite: boolean;
  parent: boolean;
  minimum: number;
  tag: string;
  source: string;
  since: string;
  rerank: boolean | "cross";
  mask: boolean;
};
export type Run = {
  reranking?: {
    candidates: number[];
    scores: number[];
    ranked: number[];
    ms: number;
  } | null;
  parts?: {
    question: string;
    rewritten: string;
    hits: number[];
    kept: number[];
    reranking: Run["reranking"];
  }[];
  split_usage?: { input: number; output: number };
  hits: number[];
  scores: number[];
  cosine: number[];
  bm25: number[];
  hybrid: number[];
  rankings: Record<Options["method"], number[]>;
  answer: string;
  score_kind: string;
  generator: string;
  notes: string[];
  steps: string[];
  eligible: number;
  rewritten: string;
  timings: Record<string, number>;
  cost: number;
  usage: { input: number; output: number };
  checks: { status: string; claim: string; overlap: number }[];
  edges: { source: number; target: number; term: string }[];
  vector: number[];
  xy: number[];
  request: Options & { question: string };
  prompt: object;
  system: string | null;
  retrieval_ms: number;
  generation_ms: number;
};
export type Metric = "hit" | "mrr" | "precision" | "recall" | "faithfulness";
export type Scores = Record<Metric, number | null>;
export type Report = {
  scores: Scores;
  rows: {
    scores: Scores;
    question: string;
    relevant: number[];
    miss?: {
      id: number;
      source: string;
      location: string;
      text: string;
      reason: string;
    };
    hits: number[];
    answer: string;
  }[];
};
export const colors = [
  "#7550f7",
  "#16b99e",
  "#398afa",
  "#f78b38",
  "#e562a1",
  "#b3a12a",
  "#63718a",
];
export const color = (idx: Index, name: string) =>
  colors[idx.sources.indexOf(name) % colors.length];
export const number = (i: number) => String(i + 1).padStart(3, "0");
export const score = (run: Run, i: number) =>
  run.scores[i].toFixed(run.request.method === "hybrid" ? 4 : 3);
export const modelName = (name: string) =>
  name === "local-tfidf" ? "TF-IDF" : name;
export const time = (ms: number) =>
  ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : ms.toFixed(1) + " ms";
export const defaults: Options = {
  k: 5,
  method: "cosine",
  groq: false,
  local: false,
  path: "direct",
  rewrite: false,
  parent: false,
  minimum: 0,
  tag: "",
  source: "",
  since: "",
  rerank: false,
  mask: true,
};
export function workspace(id?: string) {
  if (id !== undefined) sessionStorage.setItem("workspace", id);
  return sessionStorage.getItem("workspace") || "";
}
export function headers() {
  return { "X-Workspace": workspace() };
}
export async function api<T>(
  path: string,
  revision?: string,
  method = "GET",
  data?: unknown,
  background = false,
): Promise<T> {
  const url = new URL("/api/" + path, location.origin);
  if (revision) url.searchParams.set("revision", revision);
  const form = data instanceof FormData;
  const res = await fetch(url, {
    method,
    body: form ? data : JSON.stringify(data),
    headers: {
      ...headers(),
      ...(background ? { Prefer: "respond-async" } : {}),
      ...(form || !data ? {} : { "Content-Type": "application/json" }),
    },
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = result.detail;
    throw new Error(
      typeof d === "string"
        ? d
        : (d?.[0]?.msg ??
            "Unable to reach the API. Check that the backend is running."),
    );
  }
  return result;
}
export function download(name: string, data: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function submit(
  path: string,
  revision: string,
  method: string,
  data: unknown,
  progress: (label: string) => void,
) {
  const { job } = await api<{ job: string }>(
    path,
    revision,
    method,
    data,
    true,
  );
  while (true) {
    const state = await api<{
      state: string;
      label: string;
      percent: number;
      result: { revision?: string; experiment?: string };
    }>("jobs/" + job);
    if (state.state === "failed") throw new Error(state.label);
    if (state.state === "done") return state.result;
    progress(state.label + " · " + state.percent + "%");
    await new Promise((resolve) => setTimeout(resolve, 650));
  }
}
