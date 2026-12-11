// r5: offline feedback (native-offline-no-feedback).
import { expect, test } from "@playwright/test";

import { expectIdempotent, setOnline } from "../support/network";
import { openFavouriteToggle, seen, visit } from "../support/screen";

export function offlineFeedback() {
	test("an uncached screen opened offline says so and loads on reconnect (native-offline-no-feedback)", async ({
		context,
		page,
	}) => {
		await visit(page, "/events");
		const rows = page
			.getByRole("button", { name: / going/u })
			.filter({ visible: true });
		await expect(rows.nth(1)).toBeVisible();
		// Open one event online first: the web export loads each route's code
		// on demand, which an offline browser could not (a phone has it all).
		await rows.nth(0).click();
		await expect(seen(page, /^When$/iu)).toBeVisible();
		await page.goBack();
		await expect(rows.nth(1)).toBeVisible();
		await setOnline(context, page, false);
		await expect(page.getByTestId("offline-banner")).toBeVisible();
		// Another event: its detail was never fetched, so nothing is cached.
		await rows.nth(1).click();
		await expect(page).toHaveURL(/\/events\/\w+/u);
		await expect(seen(page, /^You're offline$/u)).toBeVisible();
		await expect(seen(page, /load when you reconnect/u)).toBeVisible();
		await expect(page.getByText("Nothing here yet")).toHaveCount(0);
		await setOnline(context, page, true);
		await expect(seen(page, /^When$/iu)).toBeVisible({ timeout: 20_000 });
		await expect(page.getByTestId("offline-banner")).toHaveCount(0);
	});

	test("a mutation queued offline is announced and sent on reconnect (native-offline-no-feedback)", async ({
		context,
		page,
	}) => {
		const toggle = await openFavouriteToggle(page, /us2\.demo\.titan\.tf/u);
		await setOnline(context, page, false);
		await toggle.click();
		await expect(
			seen(page, "Saved, will send when you're back online")
		).toBeVisible();
		const sent = page.waitForRequest(
			(r) => r.method() === "PUT" && r.url().endsWith("/favorite"),
			{ timeout: 20_000 }
		);
		await setOnline(context, page, true);
		expectIdempotent(await sent, "resumed favourite");
	});
}
