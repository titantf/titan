// Leaderboards open on the running season, and the all-time board is Career
// (#2051): where the old addresses lead, which tab is marked, and the choice
// of a region that stays from visit to visit.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

import { SCREENSHOT_DIR } from "../env";
import { enter } from "./kit";

const SHOTS = join(SCREENSHOT_DIR, "design-proof");
const WIDTHS = [390, 820, 1440] as const;
const SLOW = { timeout: 30_000 };
const SEASONS = "/leaderboards/seasons";
const CAREER = "/leaderboards/career";

const title = (page: Page) => page.locator("main h1").first();
/** The marked tab of the boards' own row. */
const openTab = (page: Page) =>
	page
		.locator('main nav a[aria-current="page"][href^="/leaderboards"]')
		.first();

/** Opens an address and says where it ended, path and query. */
async function landsOn(page: Page, address: string): Promise<string> {
	await page.goto(address);
	await expect(title(page)).toBeVisible(SLOW);
	const { pathname, search } = new URL(page.url());
	return pathname + search;
}

test("leaderboards open on Seasons, and Career is the all-time board", async ({
	browser,
}) => {
	test.setTimeout(240_000);
	mkdirSync(SHOTS, { recursive: true });
	const { page } = await enter(browser, "user");

	for (const width of WIDTHS) {
		await page.setViewportSize({ height: 1100, width });
		await landsOn(page, "/leaderboards");
		await expect(page).toHaveURL(SEASONS, SLOW);
		await expect(openTab(page)).toHaveText("Seasons", SLOW);
		await page.screenshot({
			animations: "disabled",
			path: join(SHOTS, `leaderboards-seasons-${width}.png`),
		});

		expect(await landsOn(page, CAREER)).toBe(CAREER);
		await expect(title(page)).toHaveText("Career Leaderboards");
		await expect(openTab(page)).toHaveText("Career", SLOW);
		// The player's own neighbours have a table too, so find this one by name.
		await expect(
			page
				.locator("main table caption", { hasText: "Career leaderboard" })
				.first()
		).toBeAttached(SLOW);
		await page.screenshot({
			animations: "disabled",
			path: join(SHOTS, `leaderboards-career-${width}.png`),
		});
	}

	// The answer is the season itself: no redirect and no empty page first.
	const first = await page.request.get("/leaderboards", { maxRedirects: 0 });
	expect(first.status()).toBe(200);
	expect(await first.text()).toContain('id="season-board"');

	// Old links with a place in them open the board they were made for.
	expect(await landsOn(page, "/leaderboards?region=eu")).toBe(
		`${CAREER}?region=eu`
	);
	expect(await landsOn(page, "/leaderboards?tab=couples")).toBe(
		"/leaderboards/couples"
	);

	// A country in the table opens its players on Career too.
	await page.goto(CAREER);
	const country = page.locator(`main table a[href^="${CAREER}?country="]`);
	await country.first().click();
	await page.waitForURL(
		(url) => url.pathname === CAREER && url.searchParams.has("country"),
		SLOW
	);
	await expect(openTab(page)).toHaveText("Career");

	// Nobody reads the old name on these pages.
	await expect(page.locator("body")).not.toContainText("Overall");
});
