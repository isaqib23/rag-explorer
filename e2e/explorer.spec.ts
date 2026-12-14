import { test, expect } from "@playwright/test";

test("trace a run from question to a citation and compare golden runs", async ({
  page,
}) => {
  await page.goto("/");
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
  await page.goto("/");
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
  await page.goto("/");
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
  await page.goto("/");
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
  await page.goto("http://127.0.0.1:18791/");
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
