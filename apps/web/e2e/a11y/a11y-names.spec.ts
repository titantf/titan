// The name a window has for a screen reader, from the first moment to the end
// (project `a11y`).
import { expect, test } from "@playwright/test";

import { session, settle } from "./kit";

test("shop: an item's window has a name while it loads and after", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out");
	await page.goto("/shop");
	await settle(page);
	// A slow answer, so that the first moment can be read.
	await page.route("**/api/items/**", async (route) => {
		await new Promise((done) => setTimeout(done, 2500));
		await route.fallback();
	});
	const card = page.locator("main .item-frame > button").first();
	await card.focus();
	await page.keyboard.press("Enter");
	const dialog = page.getByRole("dialog");
	await expect(dialog).toHaveAccessibleName(/\S/);
	await expect(dialog.locator("[aria-busy=true]")).toHaveCount(0, {
		timeout: 15_000,
	});
	// The placeholder fades out after the item is in, and takes its title along.
	await page.waitForTimeout(2000);
	await expect(dialog).toHaveAccessibleName(/^(?!Loading the item).*\S/);
	await context.close();
});
