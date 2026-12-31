// The HUDs page (issue #712) against the browser mock: which HUD is in use,
// the parked ones, one step to switch, and the window that waits for TF2.
// The moves themselves are tested in src-tauri/src/custom/{huds,swap}.rs.
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const inUse = (page: Page, name: string) =>
	page.getByRole("region", { name: `In use: ${name}` });
const parked = (page: Page) => page.getByRole("region", { name: "Parked" });
const ask = (page: Page) => page.getByRole("alertdialog");
const closeTf2 = (page: Page) =>
	page.evaluate(() =>
		(window as unknown as { closeTf2: () => void }).closeTf2()
	);

test.describe("HUDs page", () => {
	test("one step swaps the HUD in use with a parked one, and back", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "huds", ["no-auto-update"]);
		await expect(inUse(page, "toonhud")).toBeVisible();
		await page.getByRole("button", { name: "rayshud: use this" }).click();
		await expect(inUse(page, "rayshud")).toBeVisible();
		await expect(
			page.getByText("rayshud is in use. Parked: toonhud.")
		).toBeVisible();
		await expect(ask(page)).toHaveCount(0);

		await page.getByRole("button", { name: "toonhud: use this" }).click();
		await expect(inUse(page, "toonhud")).toBeVisible();
		await expect(parked(page).getByRole("listitem")).toHaveCount(1);
		expect(problems).toEqual([]);
	});

	test("the builder's starts can be read again after a failure", async ({
		page,
	}) => {
		await open(page, "huds", ["no-auto-update", "hud-down"]);
		const build = page.getByRole("region", { name: "Build your own" });
		const again = build.getByRole("button", { name: "Retry" });
		// The launcher tries twice more by itself first.
		await expect(again).toBeVisible({ timeout: 15_000 });
		await page.evaluate(() =>
			window.history.replaceState(null, "", "/?mock=no-auto-update#huds")
		);
		await again.click();
		await expect(
			build.getByRole("button", { name: /TF2|Titan|HUD/u }).first()
		).toBeVisible();
		await expect(again).toHaveCount(0);
	});

	test("the builder's starts come by themselves once titan.tf is back", async ({
		page,
	}) => {
		await open(page, "huds", [
			"no-auto-update",
			"hud-down",
			"offline",
			"back-online",
		]);
		const build = page.getByRole("region", { name: "Build your own" });
		const again = build.getByRole("button", { name: "Retry" });
		await expect(again).toBeVisible({ timeout: 15_000 });
		await page.evaluate(() => {
			window.history.replaceState(null, "", "/?mock=no-auto-update#huds");
			window.dispatchEvent(new Event("online"));
		});
		await expect(page.getByText("Back online")).toBeVisible();
		await expect(
			build.getByRole("button", { name: /TF2|Titan|HUD/u }).first()
		).toBeVisible();
		await expect(again).toHaveCount(0);
	});

	test("while TF2 runs the window waits, and goes on once it is closed", async ({
		page,
	}) => {
		await open(page, "huds", ["no-auto-update", "tf2-running"]);
		await page.getByRole("button", { name: "rayshud: use this" }).click();
		await expect(ask(page)).toContainText("TF2 is running");
		await expect(ask(page)).toContainText("Goes into TF2's custom folder");
		await expect(ask(page)).toContainText("toonhud is in use now");
		await expect(
			ask(page).getByRole("button", { name: "Waiting for TF2 to close" })
		).toBeDisabled();
		expect(await seriousViolations(page, "[role='alertdialog']")).toEqual([]);
		await closeTf2(page);
		const closed = ask(page).getByText("TF2 is closed", { exact: true });
		await expect(closed).toBeVisible({ timeout: 10_000 });
		await ask(page).getByRole("button", { name: "Use this" }).click();
		await expect(inUse(page, "rayshud")).toBeVisible();
	});

	test("asks to close TF2 when Steam doesn't say", async ({ page }) => {
		await open(page, "huds", ["no-auto-update", "tf2-unknown"]);
		await page.getByRole("button", { name: "Turn off toonhud" }).click();
		await expect(ask(page)).toContainText("Close TF2 first");
		await ask(page).getByRole("button", { name: "Turn off" }).click();
		await expect(
			page.getByRole("heading", { name: "TF2's own HUD" })
		).toBeVisible();
		await expect(parked(page).getByRole("listitem")).toHaveCount(2);
	});

	test("two HUDs that are on together become one", async ({ page }) => {
		await open(page, "huds", ["no-auto-update", "two-huds"]);
		await expect(page.getByRole("region", { name: "Also on" })).toBeVisible();
		await page.getByRole("button", { name: "toonhud: use only this" }).click();
		await expect(inUse(page, "toonhud")).toBeVisible();
		await expect(page.getByRole("region", { name: "Also on" })).toHaveCount(0);
		await expect(parked(page).getByRole("listitem")).toHaveCount(1);
	});

	test("Delete asks first, and a parked HUD may go while TF2 runs", async ({
		page,
	}) => {
		await open(page, "huds", ["no-auto-update", "tf2-running"]);
		await page.getByRole("button", { name: "Delete toonhud" }).click();
		await expect(
			ask(page).getByRole("button", { name: "Waiting for TF2 to close" })
		).toBeDisabled();
		await ask(page).getByRole("button", { name: "Cancel" }).click();
		await expect(ask(page)).toHaveCount(0);

		await page.getByRole("button", { name: "Delete rayshud" }).click();
		await expect(ask(page)).toContainText("Deletes 380 files, 12.0 MB");
		await ask(page)
			.getByRole("button", { exact: true, name: "Delete" })
			.click();
		await expect(page.getByText("Deleted rayshud.")).toBeVisible();
		await expect(parked(page)).toHaveCount(0);
		await expect(inUse(page, "toonhud")).toBeVisible();
	});

	test("one installed from Downloads is in use, and the other one is parked", async ({
		page,
	}) => {
		await open(page, "content", ["no-auto-update"]);
		await page.getByRole("button", { name: "mysthud: install" }).click();
		await ask(page).getByRole("button", { name: "Install and use" }).click();
		await page.evaluate(() => {
			location.hash = "huds";
		});
		await expect(inUse(page, "mysthud")).toBeVisible({ timeout: 20_000 });
		await expect(
			parked(page).getByRole("heading", { name: "toonhud" })
		).toBeVisible();
	});

	test("without a HUD it leads to Downloads", async ({ page }) => {
		await open(page, "huds", ["no-auto-update", "no-huds"]);
		expect(await seriousViolations(page)).toEqual([]);
		await page.getByRole("button", { name: "Open Downloads" }).click();
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Downloads"
		);
	});

	test("a right-click lists the same steps", async ({ page }) => {
		await open(page, "huds", ["no-auto-update"]);
		await parked(page)
			.getByRole("heading", { name: "rayshud" })
			.click({ button: "right" });
		await expect(page.getByRole("menuitem")).toHaveText([
			"Use this",
			"Save as file",
			"Show in folder",
			/^Delete/u,
		]);
	});
});

for (const viewport of [
	{ height: 600, width: 900 },
	{ height: 800, width: 1440 },
]) {
	test(`pictures at ${viewport.width} px: nothing is cut off`, async ({
		page,
	}, info) => {
		await page.setViewportSize(viewport);
		await open(page, "huds", ["no-auto-update"]);
		await expect(page.locator("#splash")).toHaveCount(0);
		const cut = await page
			.locator("[data-slot='page-body'] button, [data-slot='page-body'] h2")
			.evaluateAll(
				(els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length
			);
		expect(cut).toBe(0);
		await page.screenshot({
			path: info.outputPath(`huds-${viewport.width}.png`),
		});
	});
}
