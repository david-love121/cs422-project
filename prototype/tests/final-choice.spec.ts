import { expect, test, type Page } from "@playwright/test";
import { DEMO_MOVIES } from "../src/lib/demo";
import { freshSession, SESSION_KEY, type Session } from "../src/lib/session";
import { assumeCandidate } from "../src/lib/veto";

const movies = ["Soul", "The Grand Budapest Hotel"].map((title) => DEMO_MOVIES.find((movie) => movie.title === title)!);
const now = new Date("2026-11-22T19:00:00Z");

async function openTiedResults(page: Page) {
  const fresh = freshSession(now.getTime());
  const limits = { ...fresh.limits, viewers: 2, subtitles: true };
  const round: Session = {
    ...fresh, limits, phase: "choose", nomination: 2, voter: 2,
    candidates: movies.map((movie, index) => assumeCandidate(movie, limits, index)),
    ballots: [
      { [movies[0].id]: "want", [movies[1].id]: "okay" },
      { [movies[0].id]: "okay", [movies[1].id]: "want" },
    ],
  };
  await page.clock.install({ time: now });
  await page.goto("/");
  await page.getByLabel("Number of viewers").waitFor();
  await page.evaluate(({ key, round }) => sessionStorage.setItem(key, JSON.stringify(round)), { key: SESSION_KEY, round });
  await page.reload();
}

test("tied survivors remain available to save and choose until the group confirms a single pick", async ({ page }) => {
  await openTiedResults(page);
  const [first, second] = movies.map(({ title }) => title);
  const receipt = page.getByRole("region", { name: "Confirmed group choice" });
  await expect(page.getByRole("paragraph").filter({ hasText: "Tied support." })).toContainText(`${first} and ${second}`);
  await expect(receipt).toHaveCount(0);
  await page.getByRole("button", { name: `Add ${second} to shortlist` }).click();
  await expect(receipt).toHaveCount(0);
  await page.getByRole("button", { name: `Choose ${first} for tonight` }).click();
  await expect(page.getByRole("button", { name: "Confirm our choice" })).toBeDisabled();
  await page.getByRole("button", { name: "Back to results" }).click();
  await expect(receipt).toHaveCount(0);
  await page.getByRole("button", { name: `Choose ${second} for tonight` }).click();
  await page.getByRole("checkbox", { name: /We checked playback.*English subtitles/ }).check();
  await page.getByRole("button", { name: "Confirm our choice" }).click();
  await expect(receipt).toContainText(second);
  await page.reload();
  await expect(receipt).toContainText(second);
  await expect(page.getByRole("button", { name: `${second} is in your shortlist` })).toBeDisabled();
  await expect(page.getByRole("button", { name: `Add ${first} to shortlist` })).toBeEnabled();
});

test("the last confirmation rechecks elapsed time and preserves other results", async ({ page }) => {
  await openTiedResults(page);
  const chosen = movies[0].title;
  await page.getByRole("button", { name: `Choose ${chosen} for tonight` }).click();
  await page.getByRole("checkbox", { name: /We checked playback/ }).check();
  // Advance wall time without waiting for the clock's next 15-second display tick.
  await page.clock.setFixedTime(new Date(now.getTime() + 175 * 60_000));
  await page.getByRole("button", { name: "Confirm our choice" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "runtime exceeds" })).toBeVisible();
  await page.getByRole("button", { name: "Back to results" }).click();
  await expect(page.getByRole("region", { name: "Confirmed group choice" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Add ${chosen} to shortlist` })).toBeEnabled();
});
