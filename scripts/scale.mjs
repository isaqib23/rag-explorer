// Chrome only. Each collection has its own fresh guest on the benchmark server.
import { chromium } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const base = ".local/scale/";
const cases = JSON.parse(await readFile(base + "cases.json"));
const browser = await chromium.launch({ channel: "chrome" });
const url = "http://127.0.0.1:18792/";
async function collection(count, load) {
  const folder = base + count + "/";
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1040 },
    storageState: load ? undefined : folder + "session.json",
  });
  const page = await context.newPage();
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(url + (load ? "#explorer" : "#compare"));
  if (load) {
    await button("Pipeline settings").click();
    const modal = page.getByRole("dialog");
    await modal.getByLabel("Chunk size (words)").fill("160");
    await modal.getByLabel("Overlap (words)").fill("0");
    await button("Apply settings").click();
    await modal.waitFor({ state: "hidden", timeout: 60000 });
    await button("Knowledge base").click();
    await page.getByLabel("Replace collection on import").check();
    page.on("dialog", (d) => d.accept());
    await context.storageState({ path: folder + "session.json" });
    await page
      .locator("input[type=file]")
      .setInputFiles(folder + "Wikipedia.txt");
    const status = setInterval(
      async () =>
        console.log(
          count,
          await page
            .locator(".progress, [role=alert], .error")
            .allTextContents()
            .catch(() => []),
        ),
      15000,
    );
    try {
      await page
        .getByText("Chunks · " + count, { exact: true })
        .waitFor({ timeout: 1800000 });
    } finally {
      clearInterval(status);
    }
    console.log("Indexed", count);
    await context.storageState({ path: folder + "session.json" });
    await page.screenshot({ path: folder + "index.png" });
    await button("Compare RAG").click();
  }
  await page.getByLabel("Comparison question").waitFor({ timeout: 60000 });
  return page;
}
try {
  if (process.argv.includes("--load")) {
    const size = Number(process.argv.at(-1));
    assert.ok([120, 10000].includes(size));
    await collection(size, true);
  } else {
    await benchmark();
  }
} catch (e) {
  for (const c of browser.contexts())
    for (const p of c.pages()) {
      console.log((await p.locator("body").innerText()).slice(0, 650));
      await p.screenshot({ path: base + "error.png" }).catch(() => {});
    }
  throw e;
} finally {
  await browser.close();
}

async function benchmark() {
  const pages = new Map();
  const sizes = [10000, 120];
  const normalize = (text) =>
    " " +
    text
      .toLowerCase()
      .replace(/(\d),(?=\d)/g, "$1")
      .replace(/\bkilomet(?:er|re)s?\b/g, "km")
      .replace(/[^a-z0-9]+/g, " ")
      .trim() +
    " ";
  async function run(count, item, k, warmup = false) {
    const page = pages.get(count);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const question = item.question;
    await page.getByLabel("Comparison question").fill(question);
    await page.getByLabel("Hits per search").selectOption(String(k));
    await button("Run both").click();
    await button("Export trace").waitFor({ timeout: 240000 });
    const download = page.waitForEvent("download");
    await button("Export trace").click();
    const file =
      base +
      count +
      "/" +
      (warmup ? "warmup" : "q" + item.number + "-k" + k) +
      ".json";
    await (await download).saveAs(file);
    const trace = JSON.parse(await readFile(file));
    const s = trace.settings;
    assert.equal(s.question, question);
    assert.equal(s.k, k);
    assert.equal(s.model, "qwen2.5:7b");
    assert.equal(s.method, "hybrid");
    assert.equal(s.rounds, 3);
    assert.ok(!s.split && !s.cross_encoder && !s.cache && !s.source);
    const rows = [];
    for (const mode of ["traditional", "agentic"]) {
      const events = trace[mode].events;
      const end = events.at(-1);
      assert.equal(end.kind, "done", JSON.stringify(end));
      const searches = events.filter((e) => e.kind === "step" && e.tool);
      assert.ok(searches.every((e) => e.cache === "off" && e.hits.length <= k));
      const hits = new Set(searches.flatMap((x) => x.hits));
      const evidence = item.parts.map((p) => hits.has(p.gold[count]));
      const matched = item.parts.map((p) =>
        end.points.some(
          (pt) =>
            pt.id === p.gold[count] &&
            normalize(pt.text).includes(normalize(p.answer)),
        ),
      );
      rows.push({
        count,
        k,
        case: item.number,
        mode,
        question,
        evidence: evidence.filter(Boolean).length,
        matched: matched.filter(Boolean).length,
        elapsed_ms: end.elapsed,
        searches: end.searches,
        input: end.usage.input,
        output: end.usage.output,
        tokens: end.usage.input + end.usage.output,
        answer: end.points.map((pt) => pt.text).join(" "),
        outcome: end.detail,
      });
    }
    if (!warmup && item.number === 1)
      await page.screenshot({
        path: base + count + "/k" + k + ".png",
        fullPage: true,
      });
    console.log(
      count,
      k,
      item.number,
      rows.map((r) => [r.evidence, r.matched, r.elapsed_ms, r.tokens]),
    );
    return rows;
  }
  for (const count of sizes) {
    const page = await collection(count, false);
    pages.set(count, page);
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Knowledge base").click();
    await page
      .getByText("Chunks · " + count, { exact: true })
      .waitFor({ timeout: 60000 });
    await button("Compare RAG").click();
    await run(
      count,
      { question: "What is the largest city of Poland?", number: 0, parts: [] },
      3,
      true,
    );
  }
  const rows = [];
  for (const k of [3, 1]) {
    for (const item of cases) {
      for (const count of item.number % 2 === 1
        ? sizes
        : [...sizes].reverse()) {
        rows.push(...(await run(count, item, k)));
        await writeFile(base + "results.json", JSON.stringify(rows, null, 2));
      }
    }
  }
}
