// The maps and the leaderboards with a keyboard and a screen reader (project
// `a11y`): the focus stays in the page, a choice is said, no button in a link.
import { expect, type Page, test } from "@playwright/test";

import { activeInfo, session, settle } from "./kit";

const PHONE = {
	hasTouch: true,
	isMobile: true,
	viewport: { height: 844, width: 390 },
};

const badgesInLinks = (page: Page) =>
	page.locator("main a[href] [role=button][tabindex='0']");

test('maps: "Clear filters" goes away and the focus stays in the list', async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out");
	await page.goto("/maps?q=zzzz-no-such-map");
	await settle(page);
	const button = page.getByRole("button", {
		exact: true,
		name: "Clear filters",
	});
	await button.focus();
	await page.keyboard.press("Enter");
	await expect(button).toHaveCount(0);
	await expect
		.poll(async () => (await activeInfo(page)).isBody, { timeout: 6000 })
		.toBe(false);
	await context.close();
});

test('an endless list: "Load more" goes on at the first new card', async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out");
	await page.goto("/shop");
	await settle(page);
	await page
		.locator("#browse")
		.getByText("Any", { exact: true })
		.first()
		.click();
	await settle(page);
	const more = page.locator("main :is(a, button)", {
		hasText: /^Load more items$/,
	});
	const cards = page.locator("main [data-long-list=cards] > *");
	const before = await cards.count();
	await page.keyboard.press("Tab");
	await more.focus();
	await expect.poll(() => cards.count()).toBeGreaterThan(before);
	// The place of the card with the focus in the list; -1 outside the list.
	const place = () =>
		cards.evaluateAll((all) =>
			all.findIndex((card) => card.contains(document.activeElement))
		);
	await expect.poll(place, { timeout: 6000 }).toBe(before);
	await context.close();
});

test("maps: on a phone the Filters button says whether it is open", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out", PHONE);
	await page.goto("/maps");
	await settle(page);
	const filters = page.locator("main button[aria-haspopup=dialog]", {
		hasText: /^Filters/,
	});
	await expect(filters).toHaveAttribute("aria-expanded", "false");
	await filters.focus();
	await page.keyboard.press("Enter");
	await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
	await expect(filters).toHaveAttribute("aria-expanded", "true");
	await page.keyboard.press("Escape");
	await expect(filters).toBeFocused();
	await expect(filters).toHaveAttribute("aria-expanded", "false");
	await context.close();
});

test("maps: on a phone the arrow keys open the sort list", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out", PHONE);
	await page.goto("/maps?sort=name");
	await settle(page);
	const sort = page.getByRole("combobox", { name: "Sort by" });
	const list = page.getByRole("listbox", { name: "Sort by" });
	for (const key of ["ArrowDown", "ArrowUp"]) {
		await sort.focus();
		await page.keyboard.press(key);
		await expect(list).toBeVisible();
		await expect(list.locator("[aria-selected=true]")).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(list).toBeHidden();
		await expect(sort).toBeFocused();
	}
	await context.close();
});

test("leaderboards: a region says how many players it has", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out");
	await page.goto("/leaderboards/career");
	await settle(page);
	const said = page.getByRole("status").filter({ hasText: /players?\.$/ });
	await expect(said).toHaveText(/^Global/);
	const region = page
		.getByRole("navigation", { name: "Leaderboard scope" })
		.getByRole("link", { exact: true, name: "Europe" });
	await region.focus();
	await page.keyboard.press("Enter");
	await expect(said).toHaveText(/^Europe: /);
	await expect(region).toBeFocused();
	await context.close();
});

test("leaderboards: a player's badges are beside the link, not in it", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out");
	await page.goto("/leaderboards/career");
	await settle(page);
	await expect(page.locator("main td [role=button]").first()).toBeVisible();
	await expect(badgesInLinks(page)).toHaveCount(0);
	await context.close();
});
