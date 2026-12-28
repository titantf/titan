// The search, sort and filters of a long list stay on screen while the list
// scrolls (#4589), on a desktop, a tablet and a phone.
import { expect, type Page, test } from "@playwright/test";

import { forceTheme } from "../fixtures";
import { quietNetwork } from "../quiet-network";
import { openSession } from "./helpers";

const SIZES = [
	{ height: 900, width: 1440 },
	{ height: 1180, width: 820 },
	{ height: 844, width: 390 },
] as const;
const PAGES = {
	board: "/contracts/market",
	petdex: "/pets",
	shop: "/shop?category=hat",
} as const;
const OPEN = { timeout: 25_000 };
/** How far the list is scrolled over the top of the screen. */
const PAST = 200;

const bar = (page: Page) => page.locator("[data-pinned-bar]").first();

/**
 * Scrolls the list, which follows the bar, by `PAST`. The test's lists are
 * short, so the box that holds the bar and the list is made as tall as a long
 * one first.
 */
async function scrollPast(page: Page) {
	const { height, width } = page.viewportSize() ?? { height: 0, width: 0 };
	await page.mouse.move(width / 2, height * 0.7);
	await expect(async () => {
		const top = await bar(page).evaluate((el) => {
			if (el.parentElement) {
				el.parentElement.style.minHeight = "250vh";
			}
			return el.nextElementSibling?.getBoundingClientRect().top ?? 0;
		});
		if (top > -PAST) {
			await page.mouse.wheel(0, top + PAST + 20);
			await page.waitForTimeout(250);
		}
		expect(top).toBeLessThanOrEqual(-PAST);
	}).toPass(OPEN);
}

for (const size of SIZES) {
	test(`the filters of a long list stay on screen (${size.width})`, async ({
		browser,
	}, info) => {
		test.setTimeout(240_000);
		const { page } = await openSession(browser, "user");
		await page.setViewportSize(size);
		await forceTheme(page, size.width === 820 ? "dark" : "light");
		for (const [name, path] of Object.entries(PAGES)) {
			await page.goto(path);
			await expect(bar(page), path).toBeVisible(OPEN);
			await quietNetwork(page, 5000);
			await scrollPast(page);
			// Its last row is in view, whole, and answers.
			const button = bar(page)
				.getByRole("button", { name: size.width < 768 ? /filters/i : /./ })
				.filter({ visible: true })
				.last();
			await expect(button, path).toBeInViewport({ ratio: 1 });
			const { bottom, top } = await bar(page).evaluate((el) => {
				const box = el.getBoundingClientRect();
				return { bottom: box.bottom, top: box.top };
			});
			expect(top, path).toBeLessThanOrEqual(1);
			expect(bottom, path).toBeGreaterThan(40);
			// The focus on it does not move the page.
			const y = await page.evaluate(() => window.scrollY);
			await button.focus();
			await page.waitForTimeout(100);
			expect(await page.evaluate(() => window.scrollY), path).toBe(y);
			// It leaves the screen to the list.
			expect(bottom, path).toBeLessThan(size.height / 4);
			await page.screenshot({
				path: info.outputPath(`${name}-${size.width}.png`),
			});
			if (size.width < 768) {
				await button.click();
				await expect(page.getByRole("dialog"), path).toBeVisible();
				await page.keyboard.press("Escape");
				await expect(page.getByRole("dialog"), path).toBeHidden();
			}
			const over = await page.evaluate(
				() =>
					document.documentElement.scrollWidth -
					document.documentElement.clientWidth
			);
			expect(over, path).toBeLessThanOrEqual(0);
		}
	});
}
