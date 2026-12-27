// Breeding's list of pets on a phone (#2887): a drawer of half the screen at
// most, and its list scrolls inside it down to the last pet.
import { expect, test } from "@playwright/test";

import {
	expectScrolls,
	givePets,
	open,
	openPicker,
	PHONE,
	petsIn,
	placeOf,
	UPRIGHT,
} from "./kit";

test.beforeAll(givePets);

for (const size of [PHONE, UPRIGHT]) {
	test(`the last pet can be reached and picked at ${size.width}`, async ({
		browser,
	}) => {
		const page = await open(browser, "/inventory/breeding", size);
		const picker = await openPicker(page);
		await expect(picker.locator(".drawer-grip")).toBeVisible();
		const height = () =>
			picker.evaluate((el) => el.getBoundingClientRect().height);
		expect(await height()).toBeLessThanOrEqual(size.height / 2 + 1);

		const last = petsIn(picker).last();
		const box = await placeOf(picker);
		// Beside the pets: a mouse over one opens its card, a finger does not.
		await page.mouse.move(box.x + 4, box.y + box.height - 60);
		await expect(async () => {
			await page.mouse.wheel(0, 600);
			await page.waitForTimeout(100);
			await expect(last).toBeInViewport({ ratio: 0.9, timeout: 100 });
			// The end of the list, which draws the next pets, is gone.
			await expect(picker.locator("li[aria-hidden]")).toHaveCount(0, {
				timeout: 100,
			});
		}).toPass({ timeout: 20_000 });
		// Nothing pinned lies over it: the tap lands on the pet.
		await last.tap();
		await expect(picker).toBeHidden();
		await expectScrolls(page);
	});
}
