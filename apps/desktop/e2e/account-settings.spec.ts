// Settings that follow the titan.tf account (src/lib/account-settings.ts),
// against the browser mock (src/lib/mock-settings.ts).
import { expect, test } from "@playwright/test";

import { open, seriousViolations } from "./helpers";

/** Folder for screenshots of the page; none are taken without it. */
const SHOTS = process.env.PLAY_SHOTS;

test("what changed on titan.tf shows here, unless kept on this PC", async ({
	page,
}) => {
	await open(page, "settings", [
		"signed-in",
		"settings-on-site",
		"no-auto-update",
	]);
	const options = page.getByRole("textbox", { name: "Launch options" });
	await expect(options).toHaveValue("-novid -console");
	await expect(page.locator("html")).toHaveClass(/light/u);
	await expect(
		page.getByRole("button", { exact: true, name: "Light" })
	).toHaveAttribute("aria-pressed", "true");

	const keep = page.getByRole("button", {
		name: "Keep on this PC only: Launch options",
	});
	await keep.click();
	await expect(page.getByText("Kept on this PC only.")).toHaveCount(1);
	await options.fill("-high");
	await page.getByRole("button", { exact: true, name: "Save" }).click();
	await expect(options).toHaveValue("-high");
	expect(await seriousViolations(page)).toEqual([]);
	if (SHOTS) {
		await page.setViewportSize({ height: 900, width: 1280 });
		for (const theme of ["Light", "Dark"]) {
			await page.getByRole("button", { exact: true, name: theme }).click();
			await page.screenshot({
				animations: "disabled",
				path: `${SHOTS}/settings-${theme}.png`,
			});
		}
	}
	await page
		.getByRole("button", { name: "Use my account's: Launch options" })
		.click();
	await expect(options).toHaveValue("-novid -console");
	await expect(keep).toBeVisible();
});

test("a theme that was not saved goes back, and the same pick works again", async ({
	page,
}) => {
	await open(page, "settings", [
		"signed-in",
		"settings-on-site",
		"no-auto-update",
		"theme-save-fails",
	]);
	const html = page.locator("html");
	const dark = page.getByRole("button", { exact: true, name: "Dark" });
	await expect(html).toHaveClass(/light/u);
	await dark.click();
	await expect(
		page.getByText("The settings couldn't be saved. Try again.")
	).toBeVisible();
	// Still the theme that is saved.
	await expect(html).toHaveClass(/light/u);
	await expect(dark).toHaveAttribute("aria-pressed", "false");

	await dark.click();
	await expect(html).toHaveClass(/dark/u);
	// Saved this time: the next sync with titan.tf keeps it.
	await page.evaluate(() =>
		window.dispatchEvent(
			new CustomEvent("mock:account", { detail: { launchOptions: "-high" } })
		)
	);
	await expect(
		page.getByRole("textbox", { name: "Launch options" })
	).toHaveValue("-high");
	await expect(html).toHaveClass(/dark/u);
});

test("signed out, settings stay on this PC without a word about accounts", async ({
	page,
}) => {
	await open(page, "settings", ["no-auto-update"]);
	await expect(
		page.getByRole("textbox", { name: "Launch options" })
	).toHaveValue("-novid -high +exec autoexec");
	await expect(page.getByText("titan.tf account")).toHaveCount(0);
	await expect(page.getByText("Chat prefix")).toHaveCount(0);
	await page.getByRole("button", { exact: true, name: "Light" }).click();
	await expect(page.locator("html")).toHaveClass(/light/u);
	await page.reload();
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	await expect(page.locator("html")).toHaveClass(/light/u);
});

test("the chat prefix is picked here, with the choices the account has", async ({
	page,
}) => {
	await open(page, "settings", ["signed-in", "no-auto-update"]);
	const prefix = page.getByRole("combobox", { name: "Chat prefix" });
	// The button's arrow has a text of its own, so only the label is asked for.
	await expect(prefix).toContainText("Level Tier");
	await prefix.click();
	await expect(page.getByRole("option", { name: "Guild Tag" })).toHaveCount(0);
	await expect(page.getByRole("option", { name: /^Titan\+/u })).toBeDisabled();
	await page.getByRole("option", { name: "Season Rank" }).click();
	await expect(page.getByText("Chat prefix saved")).toBeVisible();
	await expect(prefix).toContainText("Season Rank");
	expect(await seriousViolations(page)).toEqual([]);
});
