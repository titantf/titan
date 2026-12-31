// The quick filters over the campaigns (#1859): All, In progress, Completed
// and Expired, with exactly one on, kept for the next visit.
import { expect, type Page, test } from "@playwright/test";

import { forceTheme, type Theme } from "../fixtures";
import { clickUntil, openSession } from "./helpers";

const PATH = "/contracts/campaign";
/** Draws the 3D merchant without a graphics card first, which takes seconds. */
const OPEN = { timeout: 25_000 };
const SIZES = [
	{ height: 900, width: 1440 },
	{ height: 1180, width: 820 },
	{ height: 844, width: 390 },
] as const;
const THEMES: readonly Theme[] = ["light", "dark"];

const chips = (page: Page) =>
	page.getByRole("group", { name: "Which campaigns" }).getByRole("button");
const chip = (page: Page, name: string) =>
	chips(page).filter({ hasText: name });

/** Only this one is on. */
async function expectOn(page: Page, name: string) {
	await expect(chip(page, name)).toHaveAttribute("aria-pressed", "true", OPEN);
	await expect(
		chips(page).and(page.locator('[aria-pressed="true"]'))
	).toHaveCount(1);
}

for (const size of SIZES) {
	for (const theme of THEMES) {
		test(`campaign quick filters (${size.width}, ${theme})`, async ({
			browser,
		}, info) => {
			const { context, page } = await openSession(browser, "user");
			await forceTheme(page, theme);
			await page.setViewportSize(size);
			const shoot = async (name: string) => {
				await page.waitForTimeout(500);
				const file = `${name}-${size.width}-${theme}.png`;
				await page.screenshot({ path: info.outputPath(file) });
			};
			await page.goto(PATH);
			await expect(chips(page)).toHaveText(
				[/^All \(/, /^In progress \(/, /^Completed \(/, /^Expired \(/],
				OPEN
			);
			await expectOn(page, "In progress");
			await shoot("progress");

			// A click before the page's own code runs does nothing.
			await clickUntil(
				chip(page, "All"),
				chip(page, "All").and(page.locator('[aria-pressed="true"]')),
				60_000
			);
			await expectOn(page, "All");
			await chip(page, "All").click();
			await expectOn(page, "All");
			await shoot("all");

			// No wider than the screen, and kept for the next visit.
			const over = await page.evaluate(
				() =>
					document.documentElement.scrollWidth -
					document.documentElement.clientWidth
			);
			expect(over).toBeLessThanOrEqual(0);
			await page.goto(PATH);
			await expectOn(page, "All");
			await page.getByRole("button", { name: "Clear all" }).click();
			await expectOn(page, "In progress");
			await context.close();
		});
	}
}
