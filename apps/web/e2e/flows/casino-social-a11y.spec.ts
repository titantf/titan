// Runtime regressions of the casino / social / forum / chat sweep: the Super
// Jackpot hydrates cleanly, icon-only controls and avatar links have names,
// and coloured user names / dimmed rows keep AA contrast in both themes.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Theme } from "../fixtures";
import { forceTheme } from "../fixtures";
import { openSession } from "./helpers";

const THEMES: Theme[] = ["light", "dark"];

/** Pages the crawl flagged for button-name / link-name / color-contrast. */
const A11Y_ROUTES = [
	"/",
	"/activity",
	"/profiles",
	"/votes",
	"/workshop",
	"/settings/sessions",
	"/inventory",
	"/forum",
	"/arcade/coinflips",
	"/arcade/jackpot",
	"/chat",
	"/servers",
	"/stats",
	"/apply",
	"/plus",
];

async function settle(page: import("@playwright/test").Page) {
	await page
		.waitForLoadState("networkidle", { timeout: 8000 })
		.catch(() => undefined);
	await page.waitForTimeout(500);
}

test("jackpot: hydrates without mismatches; slices carry one-string titles", async ({
	browser,
}) => {
	const { page, monitor, context } = await openSession(browser, "user");
	for (let visit = 0; visit < 3; visit += 1) {
		monitor.reset();
		await page.goto("/arcade/jackpot");
		await settle(page);
		expect(monitor.hydration, `hydration warnings (visit ${visit})`).toEqual(
			[]
		);
	}
	// The draw label never sits at a frozen 0:00 (it shows "Drawing…" instead).
	await expect(page.getByText(/draw in 0:00/u)).toHaveCount(0);
	const titles = await page
		.locator('svg[aria-label="Pot distribution"] title')
		.evaluateAll((els) => els.map((el) => el.childNodes.length));
	for (const count of titles) {
		expect(count).toBe(1);
	}
	await context.close();
});

for (const theme of THEMES) {
	for (const route of A11Y_ROUTES) {
		test(`a11y names + contrast ${route} (${theme})`, async ({ browser }) => {
			const { page, context } = await openSession(browser, "user");
			await forceTheme(page, theme);
			await page.goto(route);
			await settle(page);
			const result = await new AxeBuilder({ page })
				.withRules(["button-name", "link-name", "color-contrast"])
				.analyze();
			const found = result.violations.flatMap((v) =>
				v.nodes.slice(0, 5).map((n) => `${v.id}: ${n.target.join(" ")}`)
			);
			expect(found).toEqual([]);
			await context.close();
		});
	}
}
