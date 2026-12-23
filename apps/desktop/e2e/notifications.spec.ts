// Windows notifications (#1532) as the page sees them: their settings and the
// page a click opens. Windows' side is src-tauri/src/notices/.
import { expect, type Page, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

/** Folder for screenshots of the page; none are taken without it. */
const SHOTS = process.env.PLAY_SHOTS;

const toggle = (page: Page, name: string) =>
	page.getByRole("switch", { exact: true, name });

test("the switches of the account, quiet in games and private by default", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "settings", ["signed-in", "no-auto-update"]);
	const all = toggle(page, "Windows notifications");
	await expect(all).toBeChecked();
	await expect(toggle(page, "Quiet while a game runs")).toBeChecked();
	await expect(toggle(page, "Show message text")).not.toBeChecked();
	await expect(toggle(page, "Trading")).toBeChecked();
	await toggle(page, "Trading").click();
	await expect(toggle(page, "Trading")).not.toBeChecked();
	await expect(toggle(page, "Market")).toBeChecked();
	expect(await seriousViolations(page)).toEqual([]);
	if (SHOTS) {
		await page.setViewportSize({ height: 1000, width: 1280 });
		for (const theme of ["Light", "Dark"]) {
			await page.getByRole("button", { exact: true, name: theme }).click();
			await page.screenshot({
				animations: "disabled",
				path: `${SHOTS}/settings-notifications-${theme.toLowerCase()}.png`,
			});
		}
	}
	await all.click();
	await expect(all).not.toBeChecked();
	await expect(toggle(page, "Quiet while a game runs")).toHaveCount(0);
	expect(problems).toEqual([]);
});

test("nothing about them while signed out or without the server", async ({
	page,
}) => {
	await open(page, "settings", ["no-auto-update"]);
	await expect(toggle(page, "Close to tray")).toBeVisible();
	await expect(toggle(page, "Windows notifications")).toHaveCount(0);
	const search = page.getByRole("textbox", { name: "Search settings" });
	await search.fill("windows notifications");
	await expect(page.getByText(/^No settings match/u)).toBeVisible();
	await open(page, "settings", ["signed-in", "notices-off", "no-auto-update"]);
	await expect(toggle(page, "Close to tray")).toBeVisible();
	await expect(toggle(page, "Windows notifications")).toHaveCount(0);
});

test("Windows blocking them is said", async ({ page }) => {
	await open(page, "settings", [
		"signed-in",
		"notices-blocked",
		"no-auto-update",
	]);
	await expect(page.getByText(/^Windows is blocking them\./u)).toBeVisible();
});

test("a portable launcher has them off until turned on", async ({ page }) => {
	await open(page, "settings", ["signed-in", "portable", "no-auto-update"]);
	const all = toggle(page, "Windows notifications");
	await expect(all).not.toBeChecked();
	await all.click();
	await expect(all).toBeChecked();
	await expect(toggle(page, "Quiet while a game runs")).toBeChecked();
});

test("a click opens its page in the window", async ({ page }) => {
	await open(page, "home", ["signed-in", "notice-clicked", "no-auto-update"]);
	await expect(page.locator("[data-mock-site]")).toHaveText(
		"titan.tf/tickets/12"
	);
});
