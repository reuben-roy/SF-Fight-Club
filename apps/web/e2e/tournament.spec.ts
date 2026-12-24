import { expect, test, type Page } from "@playwright/test";

import { DEMO_BUNDLE } from "../src/data/generated/demo.js";

import HN_CAST from "../../../packages/intake/data/hn-weekly-cast.json" with { type: "json" };

test.beforeEach(async ({ page }) => {
  await page.route("**/api/hn-cast", (route) =>
    route.fulfill({ json: { ...HN_CAST, liveApiAvailable: true } }),
  );
  await page.route("**/api/run-live-bout", async (route) => {
    const { matchId, a, b, status } = route.request().postDataJSON();
    expect(status).toBe("locked");
    const demo = DEMO_BUNDLE.matches.find((m) => m.matchId === matchId.replace(/^hn-/, "demo-"))!;
    const fighter = (id: string, slot: "A" | "B") => {
      const entry = HN_CAST.entrants.find((e) => e.id === id)!;
      return {
        ...demo.fighters[slot],
        name: entry.name,
        spriteSeed: entry.spriteSeed,
        category: entry.category,
      };
    };
    await route.fulfill({
      json: {
        ...demo,
        matchId,
        entrantA: a,
        entrantB: b,
        winnerId: demo.resolution.winner === "A" ? a : b,
        fighters: { A: fighter(a, "A"), B: fighter(b, "B") },
        script: { ...demo.script, matchId },
      },
    });
  });
});

async function compute(page: Page) {
  await page.getByRole("button", { name: /Compute Live/ }).click();
  await expect(page.locator(".arena")).toBeVisible();
  await expect(page.locator(".arena-stage")).toBeInViewport({ ratio: 0.95 });
}

const MATCH_IDS = ["hn-r0s0", "hn-r0s1", "hn-r0s2", "hn-r0s3", "hn-r1s0", "hn-r1s1", "hn-r2s0"] as const;

const HOUSE_RULES = [
  "Every fighter is the same agent. Only the idea fights.",
  "No source, no damage. Claims without evidence hit softer. Made-up evidence blows up in your own hands.",
  "Every hit has a receipt.",
  "Nobody sees the result before the bell. Bets lock before the match is computed.",
  "The judges never see seeds, odds, names of submitters, or who the crowd likes.",
] as const;

test("full tournament: bets, bells, champion, film, reload", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/?reset=1");
  await expect(page.getByRole("heading", { name: "SF FIGHT CLUB" })).toBeVisible();
  await expect(page.getByText("Wallet: S$1000")).toBeVisible();
  await expect(page.getByText("Tournament: 0 of 7 fights complete")).toBeVisible();
  for (const rule of HOUSE_RULES) {
    await expect(page.getByText(rule)).toBeVisible();
  }

  // Film of an unplayed match is sealed.
  await page.goto("/film/hn-r2s0");
  await expect(page.getByText("Sealed until this fight completes.")).toBeVisible();

  // Tower shows no winner before any match is played.
  await page.goto("/tower");
  await expect(page.getByText("THE ORG CHART")).toBeVisible();
  await expect(page.getByTestId("tower-champion")).toHaveCount(0);

  // Open betting on the first opener and place a bet on GoModel.
  await page.goto("/match/hn-r0s0");
  await expect(page.getByText("Status: Betting open")).toBeVisible();
  const sideA = page.getByRole("radio", { name: /GoModel/ });
  await sideA.check();
  await page.getByRole("button", { name: "S$100", exact: true }).click();
  await expect(page.getByText("wallet S$900")).toBeVisible();

  // Ring the bell: betting locks.
  await page.getByRole("button", { name: "Ring the bell" }).click();
  await expect(page.getByText("Status: Bets locked")).toBeVisible();
  await expect(page.getByText(/Bets are locked. Compute/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Place S\$/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Open betting" })).toHaveCount(0);
  await compute(page);

  // Play the opener on the real arena to the finish. Receipts start empty.
  await expect(page.locator(".arena")).toBeVisible();
  await page.getByRole("button", { name: /Broadcast Mode/ }).click();
  await page.locator(".arena-pacing select").selectOption("Auto");
  await expect(page.locator(".arena-receipt")).toHaveCount(0);
  await page.getByRole("button", { name: "4x", exact: true }).click();
  await expect(page.locator(".arena-exchange")).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(async () => page.locator(".arena-receipt").count(), { timeout: 20_000 })
    .toBeGreaterThan(0);
  const firstReceipts = await page.locator(".arena-receipt").count();
  await expect
    .poll(async () => page.locator(".arena-receipt").count(), { timeout: 20_000 })
    .toBeGreaterThan(firstReceipts);
  await expect
    .poll(() =>
      page
        .locator(".arena-hp")
        .evaluateAll((bars) => bars.some((b) => Number(b.getAttribute("aria-valuenow")) < 100)),
    )
    .toBe(true);
  await expect(page.getByRole("heading", { name: "GoModel wins" })).toBeVisible({ timeout: 90_000 });
  // Winner-backed bet pays out: the wallet moves off the post-stake 900.
  await expect(page.getByText("wallet S$900")).toHaveCount(0);

  // Semis and final are not available before their feeders complete.
  await page.goto("/match/hn-r2s0");
  await expect(page.getByText("This fight is not on the card until its feeders complete.")).toBeVisible();

  // Finish the remaining matches (open, skip, no bets for speed).
  for (const id of MATCH_IDS.slice(1)) {
    await page.goto(`/match/${id}`);
    // Betting opens on arrival for available fights.
    await expect(page.getByText(/Status: (Scheduled|Betting open)/)).toBeVisible();
    const lock = page.getByRole("button", { name: "Ring the bell (lock bets)" });
    await lock.waitFor();
    await lock.click();
    await compute(page);
    await page.getByRole("button", { name: "Skip to result" }).click();
  }

  // Champion crowned on tower and home.
  await page.goto("/tower");
  await expect(page.getByTestId("tower-champion")).toContainText("GoModel");
  await expect(page.getByTestId("tower-champion")).toContainText("CEO / RUNS A COMPANY OF 8");
  await page.goto("/");
  await expect(page.getByText("Tournament: 7 of 7 fights complete")).toBeVisible();
  await expect(page.getByText("Champion: GoModel")).toBeVisible();

  // Film unlocked after completion, with the full scorecard and timeline.
  await page.goto("/film/hn-r2s0");
  await expect(page.getByText("SEALED")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /GoModel v Pryzmera/ })).toBeVisible();
  await expect(page.locator("[data-criterion]")).toHaveCount(9);
  const finalFilm = DEMO_BUNDLE.matches.find((match) => match.matchId === "demo-r2s0")?.film;
  await expect(page.locator("[data-shot]")).toHaveCount(finalFilm?.shots.length ?? 0);

  // Reload keeps tournament state.
  await page.reload();
  await expect(page.getByRole("heading", { name: /GoModel v Pryzmera/ })).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("Tournament: 7 of 7 fights complete")).toBeVisible();
});

test("final: sudden death tally and the ACQUIRED moment", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/?reset=1");

  for (const id of MATCH_IDS.slice(0, 6)) {
    await page.goto(`/match/${id}`);
    await expect(page.getByText(/Status: (Scheduled|Betting open)/)).toBeVisible();
    await page.getByRole("button", { name: "Ring the bell (lock bets)" }).click();
    await compute(page);
    await page.getByRole("button", { name: "Skip to result" }).click();
  }

  await page.goto("/match/hn-r2s0");
  await expect(page.getByText("Status: Betting open")).toBeVisible();
  await page.getByRole("button", { name: "Ring the bell (lock bets)" }).click();
  await compute(page);
  await expect(page.locator(".arena")).toBeVisible();

  await page.getByRole("button", { name: /Broadcast Mode/ }).click();
  await page.locator(".arena-pacing select").selectOption("Auto");
  await page.getByRole("button", { name: "2x", exact: true }).click();
  const pips = page.locator(".arena-pip");
  await expect(pips.last()).toBeVisible();
  await pips.last().click();

  await expect(page.locator(".arena-death")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".arena-death")).toContainText("SUDDEN DEATH");
  await expect(page.locator(".arena-death__tally")).toBeVisible();
  await expect(page.locator(".arena-winner__acquired")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".arena-winner__acquired")).toContainText("ACQUIRED");
});
