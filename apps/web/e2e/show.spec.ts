import { test, expect } from "@playwright/test";

test("the host can challenge both fighters and reveal the decision on cue", async ({ page }) => {
  await page.route("**/api/hn-cast", (route) => route.fulfill({ json: { liveApiAvailable: true } }));
  const requests: { fighter: string; previous: unknown[] }[] = [];
  await page.route("**/api/ask-fighter", (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        status: "Unproven",
        answer: "I have no sales figures.",
        activity: ["Launch file"],
        sources: [
          {
            origin: "File",
            title: "License",
            snippet: "Published prices",
            url: "https://pryzmera.com/licenses/",
          },
        ],
      },
    });
  });
  await page.goto("/");
  await page.getByRole("link", { name: /Host the pilot/ }).click();
  const advance = page.locator(".advance");
  await page.getByLabel("Voice mode").selectOption("I’ll host");
  await advance.click();
  await expect.poll(() => page.locator("audio").evaluate((a) => a.duration)).toBeGreaterThan(1);
  for (let i = 1; i < 5; i++) await advance.click();
  await expect(advance).toBeDisabled();
  await page.locator(".call").getByText("Kanly").click();
  await advance.click();
  await page.getByText("Ask a fighter").click();
  const q = page.getByLabel("Your question");
  for (const query of ["Show me a sale.", "What could prove it?", "Is your app free?"]) {
    if (query.startsWith("Is")) await page.locator(".interview-tabs").getByText("Kanly").click();
    await q.fill(query);
    await q.press("Enter");
    await expect(q).toHaveValue("");
    await expect(page.locator(".spoken")).toContainText("no sales");
  }
  expect(requests.map((r) => [r.fighter, r.previous.length])).toEqual([
    ["pryzmera", 0],
    ["pryzmera", 1],
    ["kanly", 0],
  ]);
  await q.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(advance).toContainText("Round one");
  await advance.click();
  await page.getByText("View original").click();
  await expect(page.getByRole("dialog")).toContainText("Judge’s note");
  await page.keyboard.press("Escape");
  for (let i = 7; i < 19; i++) await advance.click();
  await expect(page.getByText(/wins by/i)).toHaveCount(0);
  await page.locator(".call").getByText("Pryzmera").click();
  await advance.click();
  await expect(page.locator(".result-strip")).toContainText("You called it");
  await advance.click();
  await expect(page.locator(".seconds")).toBeVisible();
  for (let i = 21; i < 24; i++) await advance.click();
  await expect(advance).toContainText("Show the PDF");
  await expect(page.locator("footer")).toContainText("Exhibition");
});

test("phone rehearsal preserves readable dialogue and offline evidence", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/show");
  await page.getByText("Ask a fighter").click();
  await expect(page.getByRole("dialog")).toContainText("Live answers need");
  await expect(page.locator(".interview a").first()).toBeVisible();
  await page.keyboard.press("Escape");
  for (let i = 0; i < 24; i++) {
    if (i === 5) await page.locator(".call button").first().click();
    await expect(page.locator(".mic p")).toBeVisible();
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
    const box = await page.locator(".advance").boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
    await page.locator(".advance").click();
  }
});
