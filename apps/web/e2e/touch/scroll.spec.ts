// The page scrolls again after every window, whatever closed it (#2888): in
// WebKit, with touch, on an iPad mini upright (drawers) and on its side
// (windows). Alone: `e2e-one.yml`, suite `touch`.
import { expect, test } from "@playwright/test";

import {
	expectScrolls,
	givePets,
	open,
	openPicker,
	petsIn,
	pullShut,
	SIDEWAYS,
	UPRIGHT,
	windowOf,
} from "./kit";

const BREEDING = "/inventory/breeding";
const FILTERS = /filters/i;
const PET = /Seal|Balloonicorn|Touch/;

test.beforeAll(givePets);

for (const [name, size, other] of [
	["upright", UPRIGHT, SIDEWAYS],
	["on its side", SIDEWAYS, UPRIGHT],
] as const) {
	test(`a link in a window changes the page, ${name}`, async ({ browser }) => {
		const page = await open(browser, "/inventory/me?category=Pet", size);
		await page.getByRole("button", { name: PET }).first().tap();
		await windowOf(page).getByRole("button", { name: "Breed" }).tap();
		await expect(page).toHaveURL(/\/inventory\/breeding/);
		await expectScrolls(page);
	});

	test(`a pick and the keyboard close the picker, ${name}`, async ({
		browser,
	}) => {
		const page = await open(browser, BREEDING, size);
		await expectScrolls(page);
		await petsIn(await openPicker(page))
			.first()
			.tap();
		await expectScrolls(page);
	});

	test(`turning the iPad with a window open, ${name}`, async ({ browser }) => {
		const page = await open(browser, BREEDING, size);
		await openPicker(page);
		await page.setViewportSize(other);
		await page.keyboard.press("Escape");
		await expectScrolls(page);
		await openPicker(page);
		await page.setViewportSize(size);
		await petsIn(windowOf(page)).first().tap();
		await expectScrolls(page);
	});

	test(`Back with a window open, ${name}`, async ({ browser }) => {
		const page = await open(browser, "/inventory/me?category=Pet", size);
		await page.getByRole("button", { name: PET }).first().tap();
		await windowOf(page).getByRole("button", { name: "Breed" }).tap();
		await expect(page).toHaveURL(/\/inventory\/breeding/);
		await openPicker(page);
		await page.goBack();
		await expect(page).toHaveURL(/\/inventory\/me/);
		// The item window may come back with its address.
		await page.waitForTimeout(500);
		if (await windowOf(page).isVisible()) {
			await page.keyboard.press("Escape");
		}
		await expectScrolls(page);
	});
}

test("pulling the handle closes a drawer", async ({ browser }) => {
	const page = await open(browser, BREEDING, UPRIGHT);
	await openPicker(page);
	await pullShut(page);
	await expectScrolls(page);
	// While its search has the keyboard's focus.
	const picker = await openPicker(page);
	await picker.getByRole("searchbox").tap();
	await page.keyboard.type("Touch");
	await pullShut(page);
	await expectScrolls(page);
});

test("a window opened from another one", async ({ browser }) => {
	const page = await open(browser, BREEDING, UPRIGHT);
	const picker = await openPicker(page);
	await picker.getByRole("button", { name: FILTERS }).tap();
	const windows = page.locator('[role="dialog"][data-open]');
	await expect(windows).toHaveCount(2);
	// A list opened from the second: its handle closes the list alone.
	await windowOf(page).getByRole("combobox", { name: "Rarity" }).tap();
	const list = page.locator('[data-slot="select-content"]');
	await expect(list).toBeVisible();
	await pullShut(page, list);
	await expect(list).toBeHidden();
	await expect(windows).toHaveCount(2);
	await pullShut(page);
	await expect(windows).toHaveCount(1);
	await petsIn(picker).first().tap();
	await expectScrolls(page);
});
