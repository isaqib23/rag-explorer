import { expect, test } from "@playwright/test";

test("compare a two-part question, inspect a match and export both traces", async ({
  page,
}) => {
  await page.goto("/#compare");
  const compare = page.locator(".compare-rag");
  await compare
    .getByRole("button", { name: /Try a two-part question/ })
    .click();
  await expect(compare.getByLabel("Hits per search")).toHaveValue("1");
  const question = compare.getByLabel("Comparison question");
  expect((await question.boundingBox())!.height).toBeLessThan(95);
  const start = compare.getByRole("button", { name: "Run both" });
  const stop = compare.getByRole("button", { name: "Stop both" });
  await start.click();
  await expect(
    compare.getByRole("button", { name: "Export trace" }),
  ).toBeVisible({ timeout: 55000 });
  await expect(
    compare.locator(".traditional .trace-step").nth(1),
  ).toContainText("Hybrid search");
  await compare
    .locator(".traditional .trace-list .trace-source")
    .first()
    .click();
  await expect(page.getByRole("dialog")).toContainText("Chunk #");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const downloaded = page.waitForEvent("download");
  await compare.getByRole("button", { name: "Export trace" }).click();
  const trace = await downloaded;
  expect(trace.suggestedFilename()).toBe("rag-comparison.json");
  const body = JSON.parse(
    await (
      await trace.createReadStream()
    )
      .toArray()
      .then((chunks) => Buffer.concat(chunks).toString()),
  );
  expect(body.traditional.events.at(-1).searches).toBe(1);
  expect(body.agentic.events[0].title).toBe("Plan");
  if (process.env.TEST_OLLAMA) {
    expect(body.agentic.events.at(-1).kind).toBe("done");
    expect(
      body.agentic.events.some(
        (e: { title: string }) => e.title === "Check evidence",
      ),
    ).toBeTruthy();
    await start.click();
    await stop.click();
    await expect(compare.locator(".agentic .lane-badge")).toHaveText("Stopped");
    await expect(start).toBeEnabled();
  }
  await page.setViewportSize({ width: 390, height: 820 });
  expect(await page.locator("body").evaluate((el) => el.scrollWidth)).toBe(390);
});

test("split questions use separate searches and optional local scoring", async ({
  page,
}) => {
  await page.goto("/#compare");
  await page.getByRole("button", { name: /Try a two-part question/ }).click();
  await page.getByLabel("Include split questions").check();
  await page.getByRole("button", { name: "Run all three" }).click();
  const split = page.locator(".decomposed");
  await expect(split.locator(".trace-step").first()).toContainText(
    "Split question",
  );
  await expect(
    split.locator(".trace-step").filter({ hasText: "Hybrid search" }).first(),
  ).toBeVisible();
  await expect(
    split.locator(".trace-step").filter({ hasText: "Hybrid search" }),
  ).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Export trace" })).toBeVisible({
    timeout: 45000,
  });
  if (process.env.TEST_OLLAMA) {
    await page.getByRole("button", { name: "Check faithfulness" }).click();
    await expect(page.locator(".rag-review")).toHaveCount(3, {
      timeout: 25000,
    });
    await expect(split.locator(".rag-review")).toContainText(
      "Cited points supported",
    );
  }
});

test("cache is opt-in and reuses only repeated retrieval", async ({ page }) => {
  await page.goto("/#compare");
  const compare = page.locator(".compare-rag");
  const cache = compare.getByLabel("Cache retrieval");
  await expect(cache).not.toBeChecked();
  await cache.check();
  if (process.env.TEST_CROSS_ENCODER) {
    await compare.getByLabel("Cross-encoder").check();
  }
  await compare.getByLabel("Step timeout").selectOption("30");
  await compare
    .getByRole("button", { name: /Try a two-part question/ })
    .click();
  for (const status of ["Cache miss", "Cache hit"]) {
    await compare.getByRole("button", { name: "Run both" }).click();
    await expect(compare.locator(".traditional .trace-list")).toContainText(
      status,
    );
    if (process.env.TEST_CROSS_ENCODER && status === "Cache miss") {
      await expect(compare.locator(".traditional .trace-list")).toContainText(
        "Reranked",
      );
    }
    await expect(
      compare.getByRole("button", { name: "Export trace" }),
    ).toBeVisible({ timeout: 45000 });
  }
  await expect(compare.locator(".traditional .lookup-stats")).toContainText(
    "1 / 1 cached",
  );
  await expect(compare.locator(".traditional .trace-list")).not.toContainText(
    "Embed query",
  );
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.locator("body").evaluate((el) => el.scrollWidth)).toBe(390);
});
