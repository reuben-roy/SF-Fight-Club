import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const next = (page: Page) => page.locator(".fn-transport .fn-hot");
const board = (page: Page) => page.getByRole("region", { name: "Fight Night stage" });
const host = (page: Page) => page.getByRole("complementary", { name: "Host controls" });

async function vote(page: Page, name: string, reason = "", size = 1) {
  await button(page,name).click();
  if (size !== 1) await button(page,new RegExp("±" + size + " pt")).click();
  if (reason) await page.getByPlaceholder("Optional · one line for the panel").fill(reason);
  await button(page,/Lock (first impression|final call)/).click();
}
async function pitch(page: Page) {
  await button(page,/Skip film and start/).click();
  await button(page,/Meet the first/).click();
  await button(page,/Hear the other/).click();
  await button(page,/Open first/).click();
}
async function playDebate(page: Page) {
  await next(page).click();
  for (let i = 0; i < 6; i++) await next(page).click();
  await expect(next(page)).toContainText("Open final ballot");
}

test("a late projector joins the opening on the paused frame and follows the host", async ({page}) => {
  await page.goto("/studio");
  await button(page,/Roll opening/).click();
  const film = (p: Page) => p.getByLabel("SF Fight Club opening film");
  const time = (p: Page) => film(p).evaluate((v: HTMLVideoElement) => v.currentTime);
  await expect.poll(() => time(page)).toBeGreaterThan(.5);
  await film(page).press("Space");
  await expect(film(page)).toHaveJSProperty("paused",true);
  const pause = await time(page);
  const popup = page.waitForEvent("popup");
  await button(page,/Audience screen/).click();
  const screen = await popup;
  await expect.poll(() => time(screen)).toBeCloseTo(pause,1);
  await expect(film(screen)).toHaveJSProperty("paused",true);
  await expect(film(screen)).toHaveJSProperty("muted",true);
  expect(await screen.evaluate(() => window.opener === null && !sessionStorage.getItem("fight-night/session-1"))).toBe(true);
  await film(page).press("Space");
  await expect.poll(() => time(screen)).toBeGreaterThan(pause + .3);
  await button(page,/Skip film/).click();
  await expect(board(screen)).toContainText("Both are free.");
  await screen.close();
});

test("a host plays the film, reviews an argument and survives a reload without a second prediction", async ({page}) => {
  await page.goto("/");
  await page.getByRole("link",{ name:/Host Fight Night/ }).click();
  await button(page,/Roll opening/).click();
  const film = page.getByLabel("SF Fight Club opening film");
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.duration)).toBeCloseTo(12,1);
  await button(page,/Skip film/).click();
  await expect(board(page)).toContainText("Both are free.");
  await next(page).click();
  await expect(page.getByRole("img", { name:/Illustration/ })).toBeVisible();
  await next(page).click();
  await next(page).click();
  await expect(next(page)).toBeDisabled();
  await vote(page,"Device","Can it save a song?",2);
  await next(page).click();
  await button(page,/Inspect claim/).click();
  const source = page.getByRole("dialog",{name:"Check the claim"});
  await expect(source).toContainText("AI check");
  await expect(source).not.toContainText("Judge ·");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(board(page)).toContainText("The daily grind");
  await button(page,"Previous cue").click();
  await expect(host(page)).toContainText("sealed");
  await expect(button(page,"Device")).toHaveCount(0);
  await playDebate(page);
  await next(page).click();
  await vote(page,"Kanly","The recurring problem",3);
  await next(page).click();
  await expect(board(page)).toContainText("1 changed");
  await expect(board(page)).not.toContainText("5.95");
  await page.keyboard.press("ArrowRight");
  await expect(next(page)).toHaveText(/Reveal blind verdict/);
  await next(page).click();
  await expect(board(page)).toContainText("5.95");
  await expect(board(page)).toContainText("+3 pts");
  await button(page,"Challenge the verdict").click();
  await button(page,/Urgency.*Kanly/).click();
  await expect(board(page)).toContainText("Kanly +2.95");
  await button(page,/Reaching buyers/).click();
  await expect(board(page)).toContainText("Sudden death");
  await button(page,"Return to verdict").click();
  await expect(board(page)).toContainText("5.95");
  await button(page,"Open scorecards").click();
  await expect(page.getByRole("dialog")).toContainText("12 excerpts");
  await button(page,/Fragments ·/).click();
  await expect(page.locator(".fn-argument")).toHaveCount(2);
  await page.locator(".fn-argument").first().click();
  await expect(page.getByRole("dialog")).toContainText("word limit cut this argument short");
  await expect(page.getByRole("dialog")).toContainText("Judge ·");
  await button(page,"Close").click();
  await button(page,"Close").click();
  await next(page).click();
  await button(page,"Start 30s").click();
  await expect(board(page)).toContainText("00:29");
  await host(page).getByRole("button",{name:"Pause",exact:true}).click();
  await button(page,"Reset").click();
  await expect(board(page)).toContainText("00:30");
  await button(page,"Use a suggested test").click();
  await next(page).click();
  await button(page,"Season record").click();
  await expect(page.getByRole("dialog")).toContainText("+3 pts");
  await button(page,"Close").click();
  await next(page).click();
  await expect(page.getByRole("heading",{ name:"The wrong doorway",exact:true })).toBeVisible();
});

test("two guest phones, a crowd phone and a projector have separate privileges and reveals", async ({page,browser}) => {
  test.setTimeout(80000);
  await page.goto("/studio");
  await page.getByLabel("Host", {exact:true}).fill("Rae");
  for (const [i,name] of ["Nora","Eli"].entries()) {
    await button(page,/Add guest/).click();
    await page.getByLabel("Guest " + (i+1), { exact:true }).fill(name);
  }
  await button(page,"Invite phones").click();
  await page.getByLabel("Guest network").selectOption("127.0.0.1");
  await button(page,"Open phone room").click();
  const code = page.getByLabel("Invitation link");
  const audience = await code.inputValue();
  await button(page,"Nora").click();
  const first = await code.inputValue();
  await button(page,"Eli").click();
  const second = await code.inputValue();
  expect(new Set([first,second,audience]).size).toBe(3);
  const phone = async (url: string, name?: string) => {
    const seat = await browser.newPage({ viewport:{ width:390, height:844 }, isMobile:true });
    await seat.goto(url);
    if (name) {
      await seat.getByLabel("Display name").fill(name);
      await button(seat,/Take my seat/).click();
    }
    await expect(seat.getByText("You're in")).toBeVisible();
    return seat;
  };
  const [nora,eli,viewer] = await Promise.all([phone(first),phone(second),phone(audience,"Finn")]);
  await button(page,"Close").click();
  const audienceScreen = page.waitForEvent("popup");
  await button(page,/Audience screen/).click();
  const screen = await audienceScreen;
  await pitch(page);
  await expect(board(screen)).toContainText("Who gets your check?");
  expect(await screen.evaluate(() => !sessionStorage.getItem("fight-night/invites"))).toBe(true);
  await expect(screen.getByText("Host desk")).toHaveCount(0);
  expect(await screen.content()).not.toContain(first.split("#")[1]);
  await expect(next(page)).toBeDisabled();
  await button(page,/Rae.*Vote here/).click();
  await Promise.all([vote(page,"Device","Rae secret",2),vote(nora,"Kanly","Nora secret",3),
    vote(eli,"Pass"),vote(viewer,"Device","Private viewer line")]);
  await expect(board(page)).toContainText("3 / 3");
  await expect(page.locator("body")).not.toContainText("Nora secret");
  await expect(eli.locator("body")).not.toContainText("Rae secret");
  await viewer.reload();
  await expect(viewer.getByText("Private viewer line")).toBeVisible();
  await next(page).click();
  const question = "What happens to my project if the company closes?";
  await viewer.getByRole("textbox").fill(question);
  await button(viewer,/Send to host/).click();
  await expect(viewer.getByText(question)).toBeVisible();
  await expect(nora.locator("body")).not.toContainText(question);
  for (let i=0;i<6;i++) await next(page).click();
  await expect(host(page)).toContainText(question);
  await expect(board(screen)).not.toContainText(question);
  await button(page,"Approve").click();
  await button(nora,/Upvote/).click();
  await expect(host(page)).toContainText(/1 vote/);
  await button(page,"On air").click();
  await expect(board(screen)).toContainText(question);
  await button(page,"Ask a fighter").click();
  await expect(page.getByRole("dialog")).toContainText("launch file");
  await page.keyboard.press("Escape");
  await button(page,"Challenge the evidence").click();
  await expect(next(page)).toBeDisabled();
  await expect(board(screen)).toContainText("addressable spend");
  await button(page,"Rate as Rae").click();
  await button(page,"Partly").click();
  await button(nora,"No support").click();
  await button(viewer,"Supports it").click();
  await expect(host(page)).toContainText("3 responses locked");
  await expect(board(screen)).not.toContainText("Only lists");
  await expect(eli.locator("body")).not.toContainText("Only lists");
  await page.reload();
  await expect(next(page)).toBeDisabled();
  await button(page,"Reveal source check").click();
  await expect(board(screen)).toContainText("1 of 3 agreed");
  await expect(viewer.locator("body")).toContainText("Only lists");
  await expect(button(eli,"No support")).toHaveCount(0);
  await button(page,"Return to questions").click();
  await expect(board(screen)).toContainText(question);
  await next(page).click();
  await button(page,/Rae.*Vote here/).click();
  await Promise.all([vote(page,"Device","Rae stands",2),vote(nora,"Kanly","Nora stands",3),
    vote(eli,"Kanly","Eli flips"),vote(viewer,"Kanly","Viewer secret",3)]);
  await expect(board(page)).toContainText("3 / 3");
  await expect(host(page)).toContainText("1 of 1 voted");
  await expect(page.locator("body")).not.toContainText("Nora stands");
  await expect(screen.locator("body")).not.toContainText("Nora stands");
  await page.reload();
  await expect(next(page)).toBeEnabled();
  await next(page).click();
  await expect(board(screen)).toContainText("Nora");
  await expect(board(screen)).not.toContainText("Nora stands");
  await expect(host(page)).toContainText("Nora stands");
  await expect(board(page)).toContainText("Kanly");
  await expect(board(page)).toContainText("S$60k");
  await expect(board(page)).toContainText("S$25k");
  await button(page,"Give Eli the floor").click();
  await expect(board(screen)).toContainText("What did Kanly say that got you off the fence?");
  await expect(eli.locator("body")).toContainText("What did Kanly say that got you off the fence?");
  await expect(eli.locator("body")).toContainText("Eli flips");
  await expect(nora.locator("body")).not.toContainText("Eli flips");
  await expect(board(screen)).not.toContainText("Eli flips");
  await expect(board(screen)).not.toContainText("5.95");
  await button(page,"Give Rae the floor").click();
  await expect(board(screen)).toContainText("strongest argument against Device");
  await button(page,"Back to panel").click();
  await expect(board(screen)).toContainText("S$60k");
  await expect(viewer.getByText("Panel reveal")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("5.95");
  await next(page).click();
  await expect(board(screen)).toContainText("5.95");
  await expect(viewer.getByText("You beat the host!")).toBeVisible();
  await expect(board(page)).toContainText("5.95");
  await expect(board(page)).toContainText("2 guests and 1 viewer");
  await button(page,"Challenge the verdict").click();
  await button(page,/Urgency.*Kanly/).click();
  await expect(board(screen)).toContainText("Kanly +2.95");
  await expect(viewer.locator("body")).toContainText("You beat the host!");
  await button(page,"Return to verdict").click();
  await expect(board(screen)).toContainText("5.95");
  await next(page).click();
  await viewer.getByRole("textbox").fill("Offer a recovery service for studios.");
  await button(viewer,/Pitch a pivot/).click();
  await button(page,"Approve").click();
  await button(page,"On air").click();
  await expect(page.getByLabel("Proposal for a rematch")).toHaveValue("Offer a recovery service for studios.");
  await next(page).click();
  const download = page.waitForEvent("download");
  await button(page,/Download show notes/).click();
  const text = await readFile(await (await download).path(),"utf8");
  expect(text).not.toContain("Viewer secret");
  expect(text).not.toContain("seat=");
  expect(text).not.toContain("join=");
  expect(text).not.toContain("Finn");
  expect(JSON.parse(text).sourceReview).toMatchObject({ evidenceId: "E_kanly_2", model: {verdict:"unsupported"} });
  expect(JSON.parse(text).sourceReview.audience).toContainEqual({entry:"supported",count:1});
  expect(JSON.parse(text)).toMatchObject({ panelVote:"A", crowdVote:"A", audience:{votedTwice:1,beatHost:1}, changedPanelCalls:1 });
  await next(page).click();
  await expect(viewer.getByRole("alert")).toContainText("Lost contact");
  await page.reload();
  await button(page,"Season record").click();
  const record = page.getByRole("dialog");
  await expect(record).toContainText("1 of 1 · 100%");
  await expect(record).toContainText("Source votes that matched the AI");
  await record.getByText("The first dollar").click();
  await expect(record).toContainText("1 / 1 / 1");
  await expect(record).not.toContainText("Finn");
  await expect(record).not.toContainText("Nora stands");
  await button(page,"Clear local scores").click();
  await button(page,"Confirm clearing local scores").click();
  await page.reload();
  await button(page,"Season record").click();
  await expect(record).toContainText("Host a fight");
  await Promise.all([screen.close(),nora.close(),eli.close(),viewer.close()]);
});

test("one device can host all six guests with a split or a pass and no network room", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto("/studio");
  await button(page,/Wrong doorway/i).click();
  await button(page,"Silent").click();
  const names = ["Jo","Rin","Tom","May","Lea","Bob"];
  for (const [i,name] of names.entries()) {
    await button(page,/Add guest/).click();
    await page.getByLabel("Guest " + (i+1),{exact:true}).fill(name);
  }
  await expect(button(page,/Add guest/)).toBeDisabled();
  await pitch(page);
  for (const phase of ["opening","final"]) {
    for (const name of ["Host",...names]) {
      await button(page,new RegExp(name + ".*Vote here")).click();
      await vote(page, name === "Host" || phase === "final" ? "Pass" : "ArchLang");
    }
    if (phase === "opening") {
      await playDebate(page);
      await button(page,"Challenge the evidence").click();
      await button(page,"Rate as Rin").click();
      await button(page,"Partly").click();
      await page.reload();
      await expect(next(page)).toBeDisabled();
      await expect(button(page,"Rate as Rin")).toHaveCount(0);
      await button(page,"Reveal source check").click();
      await expect(board(page)).toContainText("Product site states");
      await next(page).click();
    }
  }
  await next(page).click();
  await expect(board(page)).toContainText("No deal");
  await expect(board(page)).toContainText("6 changed");
  await expect(board(page)).toContainText("Bob");
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  await next(page).click();
  await expect(board(page)).toContainText("Pryzmera");
});
