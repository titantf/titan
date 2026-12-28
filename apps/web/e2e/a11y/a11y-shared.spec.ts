// What the shared lists, popovers and phone drawers owe a keyboard and a
// screen reader (project `a11y`): a place to go on from, and a name.
import { expect, type Page, test } from "@playwright/test";

import { activeInfo, session, settle } from "./kit";

const PHONE = {
	hasTouch: true,
	isMobile: true,
	viewport: { height: 844, width: 390 },
};

/** The servers list with a search that no server matches. */
async function searchForNothing(page: Page) {
	await page.goto("/servers");
	await settle(page);
	await page
		.getByRole("searchbox", { name: "Search servers" })
		.or(page.getByRole("textbox", { name: "Search servers" }))
		.first()
		.fill("zzzz no such server");
}

/** The filter, not the table's column of the same name. */
const countryButton = (page: Page) =>
	page
		.locator("[data-slot=popover-trigger], button[aria-haspopup=dialog]")
		.filter({ hasText: /^Country/ })
		.first();

for (const name of ["Reset", "Clear filters"]) {
	test(`servers: "${name}" goes away and the focus stays in the list`, async ({
		browser,
	}) => {
		const { context, page } = await session(browser, "signed-out");
		await searchForNothing(page);
		const button = page.getByRole("button", { exact: true, name });
		await button.focus();
		await page.keyboard.press("Enter");
		await expect(button).toHaveCount(0);
		await expect
			.poll(async () => (await activeInfo(page)).isBody, { timeout: 3000 })
			.toBe(false);
		await context.close();
	});
}

test("leaderboards: the Country window says its name", async ({ browser }) => {
	const { context, page } = await session(browser, "signed-out");
	await page.goto("/leaderboards/career");
	await settle(page);
	await countryButton(page).focus();
	await page.keyboard.press("Enter");
	await expect(page.getByRole("dialog", { name: "Country" })).toBeVisible();
	await context.close();
});

test("a phone drawer shows its Close button while the keyboard is on it", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out", PHONE);
	await page.goto("/leaderboards/career");
	await settle(page);
	await countryButton(page).focus();
	await page.keyboard.press("Enter");
	const drawer = page.getByRole("dialog", { name: "Country" });
	await expect(drawer).toBeVisible();
	const close = drawer.getByRole("button", { exact: true, name: "Close" });
	for (let i = 0; i < 4; i += 1) {
		if (await close.evaluate((el) => el === document.activeElement)) {
			break;
		}
		await page.keyboard.press("Shift+Tab");
	}
	await expect(close).toBeFocused();
	const box = await close.boundingBox();
	expect(box?.width ?? 0).toBeGreaterThan(20);
	expect(box?.height ?? 0).toBeGreaterThan(20);
	await page.keyboard.press("Enter");
	await expect(drawer).toBeHidden();
	await context.close();
});

test('shop: "Show all" keeps the focus when it opens the full list', async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out");
	await page.goto("/shop");
	await settle(page);
	await page.getByRole("button", { name: /^Show all \d+$/ }).focus();
	await page.keyboard.press("Enter");
	await expect(
		page.getByRole("button", { exact: true, name: "Show less" })
	).toBeFocused();
	await context.close();
});

test("a list to choose from has the name of its button", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out");
	await page.goto("/contracts");
	await settle(page);
	const sort = page.getByRole("combobox").first();
	const name = await sort.getAttribute("aria-label");
	await sort.focus();
	await page.keyboard.press("Enter");
	await expect(page.getByRole("listbox")).toHaveAccessibleName(name ?? /./);
	await context.close();
});

test('closing "Write a post" gives the focus back to the plus button', async ({
	browser,
}) => {
	const { context, page } = await session(browser, "user", PHONE);
	await page.goto("/servers");
	await settle(page);
	const plus = page.getByRole("button", { exact: true, name: "Write a post" });
	await plus.focus();
	await page.keyboard.press("Enter");
	const dialog = page.getByRole("dialog", { name: "New post" });
	await expect(dialog).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
	await expect(plus).toBeFocused();
	await context.close();
});
