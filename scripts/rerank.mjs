// Run from the repository root with the sample collection and local Ollama.
import { chromium } from "@playwright/test";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";

const wider = process.argv.includes("--split-8");
const studySplit = wider || process.argv.includes("--split");
const root = wider
  ? ".local/split-8/"
  : studySplit
    ? ".local/split/"
    : ".local/rerank/";
const pairModes = wider
  ? ["top8", "combined"]
  : ["top3", "top20", "cross", "split", "combined"];
await mkdir(root, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1400, height: 1040 } });
const btn = (name) => page.getByRole("button", { name, exact: true });
const results = [];
const questions = [
  [
    "How does RAG reduce hallucinations?",
    ["reduces hallucinations", "to reduce hallucinations"],
  ],
  ["Why use overlap between chunks?", ["chunk overlap repeats"]],
  [
    "How is cosine similarity calculated?",
    ["cosine similarity measures", "cosine similarity equals"],
  ],
  ["What does MRR measure?", ["mean reciprocal rank"]],
  [
    "How are keyword and vector results combined?",
    ["hybrid retrieval combines", "reciprocal rank fusion adds"],
  ],
  ["How do I index a scanned PDF?", ["scanned pdfs"]],
  ["What is a text embedding?", ["an embedding is"]],
  [
    "How do I check answer faithfulness?",
    ["faithfulness measures", "to evaluate faithfulness"],
  ],
];
// Pair every labeled question once and check each part independently.
const pairs = [
  [0, 3],
  [1, 5],
  [2, 6],
  [4, 7],
];
for (const [a, b] of pairs.slice(0, studySplit ? 4 : 1)) {
  const first = questions[a][0].slice(0, -1);
  const second = questions[b][0];
  questions.push([
    first + ", and " + second[0].toLowerCase() + second.slice(1),
    [],
    [a, b],
  ]);
}
async function run(collection, i, mode) {
  const [question, phrases, labels = [i]] = questions[i];
  const splitting = mode === "split" || mode === "combined";
  const reranking = mode === "cross" || mode === "combined";
  const k = wider ? 8 : mode === "top20" ? 20 : 3;
  await page.getByLabel("Pipeline result count").selectOption(String(k));
  for (const [label, enabled] of [
    ["Split question", splitting],
    ["Cross-encoder", reranking],
  ]) {
    const block = page
      .locator(".blocks button")
      .filter({ has: page.getByText(label, { exact: true }) });
    if (((await block.getAttribute("aria-pressed")) === "true") !== enabled)
      await block.click();
  }
  await page.getByLabel("Workbench question").fill(question);
  await btn("Run pipeline").click();
  await btn("Run pipeline").waitFor();
  await page
    .locator(".workbench .pair, .workbench [role=alert]")
    .first()
    .waitFor({ timeout: 130000 });
  if (await page.locator(".workbench [role=alert]").count())
    throw Error(await page.locator(".workbench [role=alert]").innerText());
  const path = root + collection + "-" + i + "-" + mode + ".json";
  const download = page.waitForEvent("download");
  await btn("Export trace").click();
  await (await download).saveAs(path);
  const r = JSON.parse(await readFile(path));
  assert.equal(r.request.question, question);
  assert.equal(r.request.method, "hybrid");
  assert.equal(r.request.local, true);
  assert.equal(r.request.groq, false);
  assert.equal(r.request.rerank, reranking ? "cross" : false);
  assert.equal(r.request.path, splitting ? "split" : "direct");
  const passages = Object.values(r.prompt.passages).map((s) => s.toLowerCase());
  assert.equal(passages.length, k);
  if (splitting && labels.length === 2) assert.equal(r.parts.length, 2);
  for (const part of r.parts ?? [r]) {
    if (reranking) assert.equal(part.reranking.candidates.length, 20);
    assert.ok(r.hits.includes(part.hits[0]));
  }
  const ranks = labels.map(
    (id) =>
      passages.findIndex((p) =>
        questions[id][1].some((key) => p.includes(key)),
      ) + 1,
  );
  const result = {
    collection,
    question,
    mode,
    k,
    model: r.generator,
    chunks: r.cosine.length,
    first_gold_rank: phrases.length ? ranks[0] : null,
    evidence_ranks: ranks,
    split_tokens: (r.split_usage?.input ?? 0) + (r.split_usage?.output ?? 0),
    input: r.usage.input,
    output: r.usage.output,
    rerank_ms: r.timings.Rerank ?? 0,
    total_ms: r.retrieval_ms + r.generation_ms,
    answer: r.answer,
  };
  if (collection !== "warmup") {
    results.push(result);
    await writeFile(root + "runs.json", JSON.stringify(results, null, 2));
  }
  console.log(
    collection,
    i,
    mode,
    r.generator,
    ranks,
    r.usage.input,
    result.total_ms,
  );
  if (i === 8 && (mode === "cross" || mode === "combined"))
    await page.screenshot({
      path: root + collection + "-" + mode + ".png",
      fullPage: true,
    });
  return r;
}
try {
  await page.goto("http://127.0.0.1:8792/#explorer");
  await page.locator(".hit").first().waitFor();
  for (const collection of ["starter", "noisy"]) {
    if (collection === "noisy") {
      await btn("Knowledge base").click();
      assert.equal(
        await page.getByLabel("Replace collection on import").isChecked(),
        false,
      );
      await page
        .locator("input[type=file]")
        .setInputFiles("scripts/rerank-noise.md");
      await btn("Remove rerank-noise.md").waitFor({ timeout: 60000 });
    }
    await btn("Workbench").click();
    await btn("Pipeline builder").click();
    await page.getByLabel("Pipeline answer").selectOption("local");
    if (collection === "starter") await run("warmup", 6, "cross");
    for (let n = 0; n < questions.length; n++) {
      const i = studySplit ? (n + 8) % questions.length : n;
      if (wider && i < 8) continue;
      const order = studySplit
        ? i >= 8
          ? pairModes
          : ["cross", "combined"]
        : ["top3", "top20", "cross"];
      const trial = {};
      for (let j = 0; j < order.length; j++) {
        const mode = order[(i + j) % order.length];
        trial[mode] = await run(collection, i, mode);
      }
      if (trial.split) {
        for (const [j, part] of trial.combined.parts.entries()) {
          assert.deepEqual(
            part.reranking.candidates.slice(0, 3),
            trial.split.parts[j].hits,
          );
        }
      }
      if (!trial.top20) continue;
      assert.deepEqual(trial.top20.hits, trial.cross.reranking.candidates);
      assert.deepEqual(trial.top20.hits.slice(0, 3), trial.top3.hits);
      assert.deepEqual(
        trial.cross.reranking.ranked.slice(0, 3),
        trial.cross.hits,
      );
    }
  }
} catch (error) {
  await page.screenshot({ path: root + "error.png", fullPage: true });
  throw error;
} finally {
  await browser.close();
}

// A retrieval hit means at least one labeled passage reached the prompt.
// Report evidence coverage separately from answer correctness.
for (const collection of ["starter", "noisy"]) {
  if (studySplit) {
    console.table(
      pairModes.map((mode) => {
        const multi = results.filter(
          (r) =>
            r.collection === collection &&
            r.mode === mode &&
            r.evidence_ranks.length === 2,
        );
        return {
          collection,
          mode,
          questions: multi.length,
          both: multi.filter((r) => r.evidence_ranks.every(Boolean)).length,
          parts: multi.flatMap((r) => r.evidence_ranks).filter(Boolean).length,
        };
      }),
    );
  }
  if (wider) continue;
  const summary = (
    studySplit ? ["cross", "combined"] : ["top3", "cross", "top20"]
  ).map((mode) => {
    const group = results.filter(
      (r) =>
        r.collection === collection &&
        r.mode === mode &&
        r.first_gold_rank !== null,
    );
    const mean = (f) => group.reduce((sum, r) => sum + f(r), 0) / group.length;
    const times = group.map((r) => r.total_ms).sort((a, b) => a - b);
    const mid = Math.floor(times.length / 2);
    return {
      collection,
      mode,
      questions: group.length,
      hits: group.filter((r) => r.first_gold_rank > 0).length,
      mrr: mean((r) => (r.first_gold_rank ? 1 / r.first_gold_rank : 0)).toFixed(
        3,
      ),
      meanInputTokens: mean((r) => r.input).toFixed(2),
      medianMs: (
        (times[mid] + times[Math.floor((times.length - 1) / 2)]) /
        2
      ).toFixed(1),
    };
  });
  console.table(summary);
}
