import { expect, test, type Page } from "@playwright/test";
import { DEMO_MOVIES } from "../src/lib/demo";
import { freshSession, SESSION_KEY, type Session } from "../src/lib/session";
import { assumeCandidate } from "../src/lib/veto";

const titles = ["Soul", "The Grand Budapest Hotel"];

test.beforeEach(async ({ page }) => {
  const fresh = freshSession();
  const limits = { ...fresh.limits, viewers: 2 };
  const round: Session = {
    ...fresh,
    phase: "suggest",
    nomination: 2,
    limits,
    names: ["Alex", "Sam", ...fresh.names.slice(2)],
    candidates: titles.map((title, index) =>
      assumeCandidate(DEMO_MOVIES.find((movie) => movie.title === title)!, limits, index)),
  };
  await page.addInitScript(({ key, round }) => sessionStorage.setItem(key, JSON.stringify(round)), { key: SESSION_KEY, round });
  await page.goto("/");
  await page.getByRole("button", { name: "Start private voting" }).click();
});

async function expectShortlist(page: Page) {
  const review = page.getByRole("region", { name: "Shortlist review" });
  await expect(review.getByRole("article").getByRole("heading")).toHaveText(titles);
  await expect(review.getByRole("article").nth(0)).toContainText("Nominated by Alex");
  await expect(review.getByRole("article").nth(1)).toContainText("Nominated by Sam");
}

async function expectCovered(page: Page, viewer: string) {
  await expect(page.getByRole("heading", { name: `Pass the device to ${viewer}.` })).toBeVisible();
  await expect(page.getByText("RESPONSES COVERED", { exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Your response" })).toHaveCount(0);
  await expect(page.locator(".v-review-row")).toHaveCount(0);
  for (const title of titles) await expect(page.getByText(title, { exact: true })).toHaveCount(0);
}

test("before any answers are saved the first viewer can return to the submitted shortlist", async ({ page }) => {
  await expectCovered(page, "Alex");
  await page.getByRole("button", { name: "Back to shortlist", exact: true }).click();
  await expectShortlist(page);
  await page.getByRole("button", { name: "Start private voting" }).click();
  await page.locator('[data-demo="begin-turn"]').click();
  await expect(page.getByRole("heading", { name: titles[0], exact: true })).toBeVisible();
  await page.locator('[data-demo-response="veto"]').click();
  await page.getByRole("button", { name: "Back to shortlist", exact: true }).click();
  await expectShortlist(page);
  await page.getByRole("button", { name: "Start private voting" }).click();
  await page.locator('[data-demo="begin-turn"]').click();
  await expect(page.getByRole("group", { name: "Your response" }).getByRole("button", { pressed: true })).toHaveCount(0);
});

test("ballot navigation retains each viewer’s saved answers and covers them on handoff", async ({ page }) => {
  await page.locator('[data-demo="begin-turn"]').click();
  await page.locator('[data-demo-response="veto"]').click();
  await page.locator('[data-demo="save-response"]').click();
  await expect(page.getByRole("heading", { name: titles[1], exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Previous movie", exact: true }).click();
  await expect(page.getByRole("heading", { name: titles[0], exact: true })).toBeVisible();
  await expect(page.locator('[data-demo-response="veto"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Back to shortlist", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to handoff", exact: true }).click();
  await expectCovered(page, "Alex");
  await page.locator('[data-demo="begin-turn"]').click();
  await expect(page.locator('[data-demo-response="veto"]')).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Next movie", exact: true }).click();
  await expect(page.getByRole("heading", { name: titles[1], exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Review saved responses" }).click();
  await page.getByRole("button", { name: "Back to ballot", exact: true }).click();
  await expect(page.getByRole("heading", { name: titles[1], exact: true })).toBeVisible();
  await page.locator('[data-demo-response="want"]').click();
  await page.locator('[data-demo="save-response"]').click();
  await expect(page.locator(".v-review-row").first()).toContainText("Veto");
  await page.locator('[data-demo="finish-turn"]').click();

  await expectCovered(page, "Sam");
  await page.locator('[data-demo="begin-turn"]').click();
  await expect(page.getByRole("group", { name: "Your response" }).getByRole("button", { pressed: true })).toHaveCount(0);
  await expect(page.getByText("1 veto remaining", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to handoff", exact: true }).click();
  await expectCovered(page, "Sam");
  await page.locator('[data-demo="begin-turn"]').click();
  await page.getByRole("button", { name: "Review saved responses" }).click();
  await expect(page.locator(".v-review-row span").filter({ hasText: /^Not answered$/ })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Submit my ballot" })).toBeDisabled();
});
