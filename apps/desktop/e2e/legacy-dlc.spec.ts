// The retired Titan 2 DLC notice, against the browser mock (`?mock=legacy-dlc`).
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

/** The packs of the fresh copy that still have to come. */
const leftToFetch = () => localStorage.getItem("titan.legacy-dlc.fresh");

test.describe("old Titan 2 DLC", () => {
	test("is moved out of tf/custom once, with Undo; then only offered", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "content", ["legacy-dlc", "no-auto-update"]);
		const moved = page.getByText(
			/^Old Titan 2 DLC moved to tf\/custom\/_titan_backup_\S+ \(2 items, /u
		);
		await expect(moved).toBeVisible();
		expect(await seriousViolations(page)).toEqual([]);

		// No leftover entries on the Installations page.
		await page
			.getByRole("button", { exact: true, name: "Installations" })
			.click();
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Installations"
		);
		await expect(page.getByText("Titan DLC", { exact: true })).toHaveCount(0);
		await expect(page.getByText("Titan-DLC-main", { exact: true })).toHaveCount(
			0
		);

		await page.getByRole("button", { exact: true, name: "Downloads" }).click();
		await page.getByRole("button", { name: "Undo" }).click();
		await expect(
			page.getByText("Moved the old Titan 2 DLC back to tf/custom")
		).toBeVisible();
		const offer = page.getByText(
			"Old Titan 2 DLC in tf/custom: Titan DLC, Titan-DLC-main",
			{ exact: false }
		);
		await expect(offer).toBeVisible();
		await page.getByRole("button", { name: "Move to backup" }).click();
		await expect(moved).toBeVisible();
		await page.getByRole("button", { name: "Dismiss" }).click();
		await expect(moved).toHaveCount(0);
		await expect(offer).toHaveCount(0);
		expect(problems).toEqual([]);
	});

	test("is checked at launch on any page, then Titan content is downloaded fresh", async ({
		page,
	}) => {
		test.setTimeout(90_000);
		const problems = watch(page);
		await open(page, "settings", ["legacy-dlc", "no-auto-update"]);
		await expect(
			page.getByText(/^Old Titan 2 DLC moved to tf\/custom\/_titan_backup_/u)
		).toBeVisible();
		await expect(
			page.getByText(/Downloading a fresh copy of Titan content…$/u)
		).toBeVisible();
		await expect(
			page.getByText(/Downloaded a fresh copy of Titan content\.$/u)
		).toBeVisible({ timeout: 60_000 });
		expect(await seriousViolations(page)).toEqual([]);

		// The packs the player has, the current one included, came down again;
		// the one they never installed did not.
		await page.getByRole("button", { exact: true, name: "Downloads" }).click();
		await expect(page.getByText("Installed", { exact: true })).toHaveCount(2);
		expect(problems).toEqual([]);
	});

	test("Undo halfway stops the downloads (#5650)", async ({ page }) => {
		const problems = watch(page);
		await open(page, "content", ["legacy-dlc", "no-auto-update"]);
		await expect(
			page.getByText(/Downloading a fresh copy of Titan content…$/u)
		).toBeVisible();
		await page.getByRole("button", { name: "Undo" }).click();
		await expect(
			page.getByText("Moved the old Titan 2 DLC back to tf/custom")
		).toBeVisible();
		await expect(page.getByRole("progressbar")).toHaveCount(0);
		await expect(
			page.getByRole("button", { name: "Titan Core: install" })
		).toBeVisible();
		expect(await page.evaluate(leftToFetch)).toBeNull();
		expect(problems).toEqual([]);
	});

	test("a copy that was cut off asks only for the packs that are left (#5649)", async ({
		page,
	}) => {
		test.setTimeout(60_000);
		const problems = watch(page);
		await page.addInitScript(() =>
			localStorage.setItem("titan.legacy-dlc.fresh", '["core"]')
		);
		await open(page, "content", ["no-auto-update"]);
		await expect(
			page.getByRole("progressbar", { name: /Titan Core/u })
		).toBeVisible();
		// It is the last one: the pack that came down before stays as it is.
		await expect
			.poll(() => page.evaluate(leftToFetch), { timeout: 30_000 })
			.toBeNull();
		await expect(page.getByRole("progressbar")).toHaveCount(0);
		await expect(
			page.getByRole("button", { name: "Titan Core: update" })
		).toHaveCount(0);
		expect(problems).toEqual([]);
	});

	test("Undo is still there after a restart, until it is dismissed", async ({
		page,
	}) => {
		const moved = page.getByText(/^Old Titan 2 DLC moved to tf\/custom\//u);
		await open(page, "content", ["legacy-dlc", "no-auto-update"]);
		await expect(moved).toBeVisible();

		// The next start finds nothing old in tf/custom any more.
		await open(page, "content", ["no-auto-update"]);
		await expect(moved).toBeVisible();
		await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
		await page.getByRole("button", { name: "Dismiss" }).click();
		await expect(moved).toHaveCount(0);
		await page.reload();
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		await page.waitForLoadState("networkidle");
		await expect(moved).toHaveCount(0);
	});

	test("nothing shows without old DLC", async ({ page }) => {
		await open(page, "content", ["no-auto-update"]);
		await page.waitForLoadState("networkidle");
		await expect(page.getByText(/Old Titan 2 DLC/u)).toHaveCount(0);
	});
});
