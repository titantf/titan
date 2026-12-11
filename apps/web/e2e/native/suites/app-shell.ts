// r5: app-wide behaviour: the theme choice persists, a crashing screen offers
// a way home, and the web target has no local reminders.
import { expect, test } from "@playwright/test";

import { openEvent, seen, visit } from "../support/screen";

export function appShellFindings() {
	test("the theme choice survives a restart; System is selectable (native-theme-toggle-not-persisted)", async ({
		page,
	}) => {
		await visit(page, "/me");
		await expect(seen(page, /^Appearance$/iu)).toBeVisible();
		await page.getByRole("tab", { name: "Dark" }).click();
		await expect
			.poll(() => page.evaluate(() => localStorage.getItem("hype.theme")))
			.toBe("dark");
		await visit(page, "/me");
		// Restored after the restart: the app is dark, the choice is selected.
		await expect(
			page.getByRole("button", { name: "Switch to light theme" }).first()
		).toBeVisible();
		await expect(page.getByRole("tab", { name: "Dark" })).toHaveAttribute(
			"aria-selected",
			"true"
		);
		await page.getByRole("tab", { name: "System" }).click();
		await expect
			.poll(() => page.evaluate(() => localStorage.getItem("hype.theme")))
			.toBe("system");
	});

	test("a crashing screen offers Go home (native-root-error-boundary-only)", async ({
		page,
	}) => {
		// A payload the screen cannot render (event: null).
		await page.route(/\/api\/events\/[a-f0-9]{24}$/u, (route) =>
			route.fulfill({ json: { boosts: [], event: null, server: null } })
		);
		await openEvent(page);
		const home = page.getByRole("button", { name: "Go home" });
		await expect(home).toBeVisible();
		await expect(seen(page, "Something went wrong")).toBeVisible();
		await home.click();
		await expect(seen(page, /Daily rewards & quests/u)).toBeVisible();
	});

	test("no local reminder button on the web target (native-push-permission-flow)", async ({
		page,
	}) => {
		await openEvent(page);
		await expect(seen(page, /Your RSVP/iu)).toBeVisible();
		await expect(page.getByText(/^Remind me/u)).toHaveCount(0);
	});
}
