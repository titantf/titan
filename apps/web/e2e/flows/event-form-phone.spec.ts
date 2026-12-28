// On a phone every field of the event form stays inside its card.
import { expect, test } from "@playwright/test";

import { quietNetwork } from "../quiet-network";
import { openSession } from "./helpers";

test("event form: no field sticks out of its card on a phone", async ({
	browser,
}, info) => {
	const { context, page } = await openSession(browser, "user");
	await page.setViewportSize({ height: 844, width: 390 });
	await page.goto("/events/new");
	await quietNetwork(page, 6000);
	const details = page.locator("#description");
	await expect(details).toBeVisible({ timeout: 20_000 });

	const out = await page.evaluate(() =>
		[...document.querySelectorAll("main section [id]")]
			.filter((field) => {
				const card = field.closest("section")?.getBoundingClientRect();
				const box = field.getBoundingClientRect();
				return box.width > 0 && card && box.right > card.right + 1;
			})
			.map((field) => field.id)
	);
	await details.evaluate((el) => el.scrollIntoView({ block: "center" }));
	await page.waitForTimeout(400);
	await page.screenshot({
		animations: "disabled",
		path: info.outputPath("event-form-390.png"),
	});
	await page.setViewportSize({ height: 900, width: 1440 });
	await page.waitForTimeout(400);
	await details.evaluate((el) => el.scrollIntoView({ block: "center" }));
	await page.screenshot({
		animations: "disabled",
		path: info.outputPath("event-form-1440.png"),
	});
	expect(out).toEqual([]);
	await context.close();
});
