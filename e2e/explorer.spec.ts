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
