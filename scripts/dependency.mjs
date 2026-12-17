// A controlled two-hop test through Chrome. Only synthetic facts are uploaded.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const root = ".local/dependency/";
const oneHit = process.argv.includes("--one-hit");
const changedOnly = process.argv.includes("--changed-only");
assert.ok(!(oneHit && changedOnly));
await mkdir(root, { recursive: true });
const domains = [
  {
    name: "shipping",
    items:
      "Marigold Summit Driftwood Coral Opal Slate Jasper Lumen Quartz Tundra Fennel Birch Aspen Quill River Flint Spruce Linden Violet Amber",
    links:
      "Prague Oslo Lisbon Kyoto Lima Dublin Cairo Seoul Vienna Madrid Nantes Sydney Milan Bristol Toronto Berlin Riga Helsinki Boston Tokyo",
    question: (x) =>
      "Which depot ships the " +
      x +
      " product line, and how many days does delivery take from that depot?",
    first: (x, y) =>
      "The " + x + " product line ships from the " + y + " depot.",
    second: (y, z) => "Delivery from the " + y + " depot takes " + z + " days.",
    value: (i) => 2 + i,
  },
  {
    name: "support",
    items:
      "Lantern Beacon Quartzite Harbor Northwind Sunrise Cloudburst Finch Eclipse Orchard Nimbus Arrow Copper Redwood Frost Monarch Tide Radar Summitview Willow",
    links:
      "Orion Falcon Dolphin Juniper Cardinal Osprey Condor Lynx Heron Comet Garnet Meteor Badger Maple Wolf Cypress Panther Otter Cedar Tiger",
    question: (x) =>
      "Which team maintains the " +
      x +
      " service, and what is that team's phone extension?",
    first: (x, y) =>
      "The " + x + " service is maintained by the " + y + " team.",
    second: (y, z) =>
      "The phone extension for the " + y + " team is " + z + ".",
    value: (i) => 3107 + i * 37,
  },
  {
    name: "events",
    items:
      "Mosaic Pottery Calligraphy Origami Typography Robotics Sketching Sculpting Painting Photography Ceramics Knitting Woodworking Coding Weaving Design Writing Animation Printing Chess",
    links:
      "Lotus Oak Daisy Orchid Jasmine Aster Lagoon Cobalt Horizon Iris Palm Marina Pine Azure Pearl Delta Emerald Sapphire Indigo Cedarwood",
    question: (x) =>
      "Which room hosts the " +
      x +
      " workshop, and how many seats does that room have?",
    first: (x, y) => "The " + x + " workshop is held in the " + y + " room.",
    second: (y, z) => "The " + y + " room has " + z + " seats.",
    value: (i) => 23 + 3 * i,
  },
];
function shuffle(rows, seed) {
  const a = rows.slice();
  for (let i = a.length - 1; i > 0; i--) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function dataset(changed) {
  const first = [],
    second = [],
    queries = [];
  for (const [group, d] of domains.entries()) {
    const keys = shuffle(d.links.split(" "), 3411 + group);
    const values = shuffle(
      keys.map((_, i) => String(d.value(i))),
      770 + group,
    );
    for (const [i, x] of d.items.split(" ").entries()) {
      const j = (i + (changed ? 7 : 0)) % keys.length;
      const link = keys[j],
        value = values[j];
      first.push(d.first(x, link));
      second.push(d.second(keys[i], values[i]));
      if (i < 4)
        queries.push({
          domain: d.name,
          question: d.question(x),
          link,
          value,
          first: d.first(x, link),
          second: d.second(link, value),
        });
    }
  }
  const docs = [shuffle(first, 413), shuffle(second, 922)];
  const chunks = docs.flat();
  assert.equal(new Set(chunks).size, 120);
  for (const q of queries) {
    q.ids = [chunks.indexOf(q.first), chunks.indexOf(q.second)];
    assert.ok(q.ids[0] >= 0 && q.ids[0] < 60 && q.ids[1] >= 60);
    assert.ok(
      !q.question.toLowerCase().includes(q.link.toLowerCase()) &&
        !q.question.includes(q.value),
    );
    assert.ok(!q.first.includes(q.value));
  }
  return { queries, docs };
}
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1060 },
  reducedMotion: "reduce",
});
const button = (name) => page.getByRole("button", { name, exact: true });
const data = [dataset(false), dataset(true)];
assert.deepEqual(data[0].docs[1], data[1].docs[1]);
for (const [i, q] of data[0].queries.entries()) {
  const changed = data[1].queries[i];
  assert.equal(q.question, changed.question);
  assert.notEqual(q.link, changed.link);
  assert.notEqual(q.value, changed.value);
}
await writeFile(root + "fixture.json", JSON.stringify(data, null, 2));
async function load(index) {
  const docs = data[index].docs;
  await button("Knowledge base").click();
  await page.getByLabel("Replace collection on import").check();
  await page.locator("input[type=file]").setInputFiles(
    docs.map((lines, i) => ({
      name: i ? "Directory.txt" : "Assignments.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(lines.join("\n\n")),
    })),
  );
  const passages = page.locator(".library .scroll .list-item p");
  await page
    .locator(".library .scroll .list-item")
    .getByText(docs[0][0], { exact: true })
    .waitFor({ timeout: 60000 });
  assert.deepEqual(await passages.allTextContents(), docs.flat());
  await button("Compare RAG").click();
  await page.getByLabel("Agent search limit").selectOption("2");
  await page.getByLabel("Local model").selectOption("qwen2.5:7b");
}
async function run(index, id, k, question) {
  const name = index + "-" + id + "-" + k;
  await page.getByLabel("Comparison question").fill(question);
  await page.getByLabel("Hits per search").selectOption(String(k));
  await button("Run both").click();
  await button("Export trace").waitFor({ timeout: 150000 });
  const download = page.waitForEvent("download");
  await button("Export trace").click();
  const path = root + name + ".json";
  await (await download).saveAs(path);
  const t = JSON.parse(await readFile(path));
  const s = t.settings;
  assert.equal(s.question, question);
  assert.equal(s.k, k);
  assert.equal(s.rounds, 2);
  assert.equal(s.model, "qwen2.5:7b");
  assert.equal(s.method, "hybrid");
  assert.ok(!s.cache && !s.cross_encoder && !s.split && !s.source);
  const summary = [];
  for (const lane of ["traditional", "agentic"]) {
    const ev = t[lane].events,
      end = ev.at(-1);
    if (end.kind === "error" && typeof id === "number") {
      console.warn(name, lane, end.detail);
    } else {
      assert.equal(end.kind, "done", end.detail);
    }
    assert.ok(ev.some((e) => e.info?.includes("all-minilm")));
    const searches = ev.filter((e) => e.kind === "step" && e.tool);
    assert.ok(searches.every((e) => e.hits.length <= k && e.cache === "off"));
    summary.push([
      end.searches,
      end.points?.length ?? "error",
      end.elapsed,
      searches[1]?.detail ?? "",
    ]);
  }
  console.log(name, JSON.stringify(summary));
  if (id === 0)
    await page.screenshot({ path: root + name + ".png", fullPage: true });
}
try {
  page.on("dialog", (d) => d.accept());
  await page.goto("http://127.0.0.1:18793/#explorer");
  for (const [version, world] of data.entries()) {
    if (oneHit && version) break;
    if (changedOnly && !version) continue;
    await load(version);
    await run(
      version,
      "warmup",
      oneHit ? 1 : 2,
      "Which depot ships the Amber product line?",
    );
    for (const [id, q] of world.queries.entries()) {
      for (const k of oneHit ? [1] : version ? [2] : id % 2 ? [4, 2] : [2, 4])
        await run(version, id, k, q.question);
    }
  }
} catch (e) {
  console.log((await page.locator("body").innerText()).slice(0, 600));
  await page.screenshot({ path: root + "error.png" });
  throw e;
} finally {
  await browser.close();
}
