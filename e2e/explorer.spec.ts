import { test, expect } from "@playwright/test";

test("trace a run from question to a citation and compare golden runs", async ({
  page,
}) => {
  await page.goto("/#explorer");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(page.locator(".hit")).toHaveCount(5);
  await button("Expand map").click();
  await button("Zoom in").click();
  await button("Collapse map").click();
  await page.getByLabel("Projection").selectOption("pca");
  await page
    .getByLabel("Question", { exact: true })
    .fill("What is cosine similarity?");
  await button("Run query").click();
  await expect(page.locator(".answer p")).toContainText(/cosine similarity/i);
  await page.locator(".cite").first().click();
  await expect(page.getByRole("dialog")).toContainText("Ranking signals");
  await button("Close").click();
  await button("Cosine similarity").click();
  await page.locator(".compare button").first().click();
  await expect(page.locator(".heat svg")).toHaveCount(3);
  await button("Close").click();
  await button("History").click();
  await expect(page.locator(".list-item")).toHaveCount(2);
  await page.locator(".list-item").last().click();
  await expect(page.getByLabel("Question", { exact: true })).toHaveValue(
    /hallucinations/,
  );
  await button("Evaluation").click();
  await button("Run evaluation").click();
  await expect(page.getByText("Question breakdown")).toBeVisible();
  await page.getByLabel("Retrieval method").selectOption("hybrid");
  await button("Run evaluation").click();
  await expect(page.getByText(/prior/)).toBeVisible();
});

test("import, re-chunk and search a private collection on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#explorer");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(page.locator(".hit").first()).toBeVisible();
  await button("Knowledge base").click();
  await page.getByLabel("Replace collection on import").check();
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("input[type=file]").setInputFiles({
    name: "colors.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "The cobalt bird lives in the northern forest and eats wild berries in spring.",
    ),
  });
  await expect(page.getByText("Chunks · 1", { exact: true })).toBeVisible();
  await button("Pipeline settings").click();
  await page.getByLabel("Chunk size (words)").fill("8");
  await page.getByLabel("Overlap (words)").fill("2");
  await button("Apply settings").click();
  await expect(page.getByText("Chunks · 2", { exact: true })).toBeVisible();
  await button("Playground").click();
  await page.getByLabel("Question", { exact: true }).fill("berries");
  await button("Run query").click();
  await expect(page.locator(".answer p")).toContainText("berries");
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBe(
    390,
  );
  await button("Knowledge base").click();
  await button("Remove colors.txt").click();
  await expect(page.getByText("Chunks · 0", { exact: true })).toBeVisible();
});

test("explore help, the 3D view and the pairwise similarity grid", async ({
  page,
}) => {
  await page.goto("/#explorer");
  const stage = page.locator(".stage button").nth(2);
  await stage.focus();
  await expect(page.getByRole("tooltip")).toContainText("list of numbers");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.getByLabel("Projection").selectOption("3d");
  await expect(page.locator(".point")).toHaveCount(120);
  await page.getByLabel("Projection").selectOption("heat");
  await expect(page.locator(".cells button")).toHaveCount(100);
  await page.locator(".cells button").first().click();
  await expect(page.getByRole("dialog")).toContainText("Vector values");
});

test("save a workspace and recover from a duplicate upload", async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/#explorer");
  await expect(page.locator(".hit").first()).toBeVisible();
  await button("Workspaces").click();
  await page.getByLabel("New workspace").fill("Research");
  await button("Create workspace").click();
  const upload = async (name: string) => {
    const choose = page.waitForEvent("filechooser");
    await page.locator(".drop").click();
    await (
      await choose
    ).setFiles({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from("Library opens each weekend at ten."),
    });
  };
  await upload("hours.txt");
  await expect(page.getByText("Chunks · 1", { exact: true })).toBeVisible();
  await upload("another-copy.txt");
  await expect(page.getByRole("alert")).toContainText("duplicates");
  await page.reload();
  await button("Knowledge base").click();
  await expect(page.locator(".doc")).toHaveCount(1);
  await expect(page.locator(".doc")).toContainText("hours.txt");
  await button("Workspaces").click();
  await page.getByRole("dialog").getByText("Getting started").click();
  await button("Knowledge base").click();
  await expect(page.locator(".doc")).toHaveCount(5);
});

test("a mobile help note opens by touch and stays in the viewport", async ({
  browser,
}) => {
  const page = await browser.newPage({
    hasTouch: true,
    viewport: { width: 360, height: 740 },
  });
  await page.goto("http://127.0.0.1:18791/#explorer");
  await page.getByRole("button", { name: "Pipeline settings" }).tap();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Explain this setting" })
    .first()
    .tap();
  const tip = dialog.getByRole("tooltip");
  await expect(tip).toBeVisible();
  await expect(tip).toBeInViewport({ ratio: 1 });
  await page.close();
});

test("ask about one document, inspect the same evidence and start over", async ({
  page,
}) => {
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(button("Ask Documents")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Pipeline settings")).toHaveCount(0);
  const choose = page.waitForEvent("filechooser");
  await button("Upload files").click();
  await (
    await choose
  ).setFiles({
    name: "definitions.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "Dental care means visits to the dentist. Vision is covered at 100%.",
    ),
  });
  await expect(page.locator(".scope-display")).toHaveText("definitions.txt");
  await page
    .getByLabel("Ask a question", { exact: true })
    .fill("is dental is fully covered");
  await button("Send question").click();
  await expect(page.locator(".reading")).toContainText(
    "couldn’t confirm coverage",
  );
  await page.locator(".references button").first().click();
  await expect(page.getByRole("dialog")).toContainText("Dental care means");
  await expect(page.getByRole("dialog")).not.toContainText("Ranking signals");
  await button("Close").click();
  await button("Inspect in RAG Explorer").click();
  await expect(page.locator(".answer p")).toContainText(
    "couldn’t confirm coverage",
  );
  await expect(page.locator(".hit")).toHaveCount(1);
  await button("Ask Documents").click();
  await expect(page.locator(".reading")).toHaveCount(1);
  await button("New chat").click();
  await expect(page.locator(".reading")).toHaveCount(0);
  await expect(page.locator(".scope-display")).toHaveText("definitions.txt");
});

test("switch experiences on a phone without overflowing", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await page.getByRole("button", { name: "Choose documents" }).click();
  await page.locator(".scope-files button").nth(1).click();
  await expect(page.locator(".scope-display")).toContainText(".md");
  expect(await page.locator("body").evaluate((b) => b.scrollWidth)).toBe(360);
  await page.getByRole("button", { name: "RAG Explorer", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Pipeline settings" }),
  ).toBeVisible();
  expect(await page.locator("body").evaluate((b) => b.scrollWidth)).toBe(360);
  await page.goBack();
  await expect(page.locator(".scope-display")).toContainText(".md");
});

test("resume, continue and delete a saved chat without deleting its source", async ({
  page,
}) => {
  await page.goto("/");
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  page.on("dialog", (d) => d.accept());
  const choose = page.waitForEvent("filechooser");
  await btn("Upload files").click();
  await (
    await choose
  ).setFiles({
    name: "terms.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Dental Care means routine cleanings."),
  });
  await expect(page.locator(".scope-display")).toHaveText("terms.txt");
  await page
    .getByLabel("Ask a question", { exact: true })
    .fill("Is dental covered?");
  await btn("Send question").click();
  await expect(page.locator(".reading")).toHaveCount(1);
  await page.reload();
  await btn("Saved chats").click();
  await page.locator(".saved-chat .list-item").first().click();
  await expect(page.locator(".reading")).toHaveCount(1);
  await page
    .getByLabel("Ask a question", { exact: true })
    .fill("Is it fully covered?");
  await btn("Send question").click();
  await expect(page.locator(".reading")).toHaveCount(2);
  await btn("Saved chats").click();
  await btn("Delete chat Is dental covered?").click();
  await expect(page.locator(".saved-chat")).toHaveCount(0);
  await btn("Close").click();
  await expect(page.locator(".reading")).toHaveCount(0);
  await expect(page.locator(".scope-display")).toHaveText("terms.txt");
});

test("build and replay a pipeline, then trace graph evidence", async ({
  page,
}) => {
  await page.goto("/#explorer");
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(page.locator(".hit").first()).toBeVisible();
  await btn("Workbench").click();
  await btn("Pipeline builder").click();
  await page.getByLabel("Replay a recent query").selectOption("0");
  await page
    .locator(".blocks button")
    .filter({ hasText: "Graph search" })
    .dragTo(page.locator(".chain"));
  await expect(page.locator(".chain")).toContainText("Graph search");
  await btn("Run pipeline").click();
  await expect(page.locator(".workbench .pair")).toContainText("New pipeline");
  await expect(page.locator(".workbench .pair")).toContainText("Original");
  await btn("Knowledge graph").click();
  await page.locator(".concept:not(.center)").first().click();
  await page.locator(".connections .list-item").first().click();
  await expect(page.getByRole("dialog")).toContainText("Words");
  await btn("Close").click();
  await page.setViewportSize({ width: 375, height: 830 });
  expect(await page.locator("body").evaluate((b) => b.scrollWidth)).toBe(375);
});

test("apply a measured method and result count to the playground", async ({
  page,
}) => {
  await page.goto("/#explorer");
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await btn("Evaluation").click();
  await page
    .getByRole("combobox", { name: "Compare", exact: true })
    .selectOption("optimize");
  await btn("Run evaluation").click();
  await expect(page.locator(".lab tbody tr")).toHaveCount(6);
  await page.locator(".lab tbody tr").last().locator("button").click();
  await btn("Use these settings in Playground").click();
  await expect(page.locator(".stage").nth(3)).toContainText("Top 6");
  await expect(page.locator(".stage").nth(3)).toContainText("Hybrid");
});

test("dropdowns reserve space for one centered arrow across both views", async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  async function checkDropdowns() {
    const controls = page.locator("select:visible");
    await expect(controls.first()).toBeVisible();
    for (const control of await controls.all()) {
      await expect(control).toHaveCSS("appearance", "none");
      await expect(control).toHaveCSS("background-position-y", "50%");
      const space = await control.evaluate((el) => {
        const css = getComputedStyle(el);
        return (
          parseFloat(css.paddingRight) -
          parseFloat(css.getPropertyValue("--arrow-inset")) -
          parseFloat(css.backgroundSize)
        );
      });
      expect(space).toBeGreaterThanOrEqual(8);
    }
  }
  await page.goto("/");
  await checkDropdowns();
  await button("Compare documents").click();
  await checkDropdowns();
  await button("RAG Explorer").click();
  await checkDropdowns();
  await expect(page.locator(".choice svg")).toHaveCount(0);
  await button("Pipeline settings").click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("summary").first().click();
  await checkDropdowns();
  await page.setViewportSize({ width: 375, height: 812 });
  const strategy = dialog.getByLabel("Chunking strategy");
  await strategy.press("s");
  await expect(strategy).toHaveValue("semantic");
  await checkDropdowns();
  await page.emulateMedia({ forcedColors: "active" });
  await expect(strategy).toHaveCSS("background-image", "none");
  await expect(strategy).not.toHaveCSS("appearance", "none");
});

test("cross-encoder shows rank changes and keeps only Top K", async ({
  page,
}) => {
  test.skip(!process.env.TEST_CROSS_ENCODER, "Requires the local MiniLM files");
  await page.goto("/#explorer");
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(page.locator(".hit").first()).toBeVisible();
  await btn("Pipeline settings").click();
  await page
    .getByRole("dialog")
    .getByLabel("Top K", { exact: true })
    .selectOption("3");
  await page.getByRole("dialog").getByText("Filters & advanced search").click();
  await page
    .getByRole("dialog")
    .getByLabel("Rerank results")
    .selectOption("cross");
  await btn("Apply settings").click();
  await expect(page.locator(".hit")).toHaveCount(3);
  await btn("Inspect answer trace").click();
  const ranks = page
    .getByRole("dialog")
    .locator("details")
    .filter({ hasText: "Cross-encoder" });
  await ranks.locator("summary").click();
  await expect(ranks.locator("button").filter({ hasText: "Kept" })).toHaveCount(
    3,
  );
  await expect(ranks.locator("button").first()).toContainText("→ 1");
  await btn("Close").click();
  await btn("Workbench").click();
  await btn("Pipeline builder").click();
  const block = (label: string) =>
    page
      .locator(".blocks button")
      .filter({ has: page.getByText(label, { exact: true }) });
  await block("Cross-encoder").click();
  await expect(page.locator(".chain")).toContainText("Cross-encoder");
  await block("Rerank").click();
  await expect(page.locator(".chain")).not.toContainText("Cross-encoder");
});

test("split and rerank keeps a match per question in the final three", async ({
  page,
}) => {
  test.skip(
    !process.env.TEST_CROSS_ENCODER,
    "Requires local cross-encoder weights",
  );
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/#explorer");
  await expect(page.locator(".hit").first()).toBeVisible();
  await btn("Workbench").click();
  await btn("Pipeline builder").click();
  for (const label of ["Split question", "Cross-encoder"]) {
    await page.locator(".blocks").getByText(label, { exact: true }).click();
  }
  await page.getByLabel("Pipeline result count").selectOption("3");
  await page
    .getByLabel("Workbench question")
    .fill("How does RAG reduce hallucinations, and what does MRR measure?");
  await btn("Run pipeline").click();
  const result = page.locator(".workbench .pair");
  await expect(result).toContainText("2 parts");
  await expect(result).toContainText("what does MRR measure");
  const download = page.waitForEvent("download");
  await btn("Export trace").click();
  const trace = await download;
  const data = JSON.parse(
    Buffer.concat(await (await trace.createReadStream()).toArray()).toString(),
  );
  expect(data.hits).toHaveLength(3);
  expect(new Set(data.hits).size).toBe(3);
  expect(data.parts).toHaveLength(2);
  for (const part of data.parts) {
    expect(part.kept[0]).toBe(part.reranking.ranked[0]);
    expect(data.hits).toContain(part.kept[0]);
  }
  await btn("Inspect run").click();
  await btn("Inspect answer trace").click();
  await expect(page.getByRole("dialog").getByText(/MiniLM scored/)).toHaveCount(
    2,
  );
  await btn("Close").click();
  await btn("Workbench").click();
  await page.getByLabel("Pipeline result count").selectOption("1");
  await btn("Run pipeline").click();
  await expect(page.locator(".workbench [role=alert]")).toContainText(
    "at least 2",
  );
});
