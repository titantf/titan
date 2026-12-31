// The HUD builder in the launcher (issue #584) against the browser mock:
// build one, install it, switch back, uninstall it, and wait for TF2. The
// board and the steps are titan.tf's (packages/site); the files themselves are
// tested in src-tauri/src/custom/built_hud/tests.rs.
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const NAME = "Night Shift";
const TOONHUD_PARKED = `${NAME} is in use. Parked: toonhud.`;

const inUse = (page: Page, name: string) =>
	page.getByRole("region", { name: `In use: ${name}` });
const parked = (page: Page) => page.getByRole("region", { name: "Parked" });
const tab = (page: Page, name: string) =>
	page.getByRole("tab", { exact: true, name });
const nameField = (page: Page) =>
	page.getByRole("textbox", { exact: true, name: "Name" });
const install = (page: Page) =>
	page.getByRole("button", { exact: true, name: "Install in TF2" });
const board = (page: Page) =>
	page.getByRole("img", { name: "as your HUD draws it" });
const closeTf2 = (page: Page) =>
	page.evaluate(() =>
		(window as unknown as { closeTf2: () => void }).closeTf2()
	);

/** Starts from the Comp preset, under a name of its own. */
async function build(page: Page) {
	await expect(board(page)).toBeVisible({ timeout: 20_000 });
	await page.getByRole("button", { name: /^Comp\b/u }).click();
	await expect(nameField(page)).toHaveValue("Comp");
	await nameField(page).fill(NAME);
	await nameField(page).press("Enter");
	await tab(page, "Install").click();
}

test.describe("HUD builder", () => {
	test("build, install, switch back and uninstall", async ({ page }) => {
		const problems = watch(page);
		await open(page, "huds", ["no-auto-update"]);
		await expect(inUse(page, "toonhud")).toBeVisible();
		await tab(page, "Builder").click();
		await build(page);

		await expect(page.getByText("Goes into TF2's custom folder")).toBeVisible();
		await expect(page.getByText("toonhud is in use now")).toBeVisible();
		await page.getByRole("button", { name: "Save as file" }).click();
		await expect(page.getByText(`Saved ${NAME} as a file.`)).toBeVisible();
		await page.getByRole("button", { name: "Save layout" }).click();
		await expect(page.getByText(`Saved the layout of ${NAME}.`)).toBeVisible();

		await install(page).click();
		await expect(page.getByText(TOONHUD_PARKED)).toBeVisible();
		await expect(install(page)).toHaveCount(0);
		await page.getByRole("button", { name: "Open My HUDs" }).click();
		await expect(inUse(page, NAME)).toContainText("Made in the builder");
		await expect(
			parked(page).getByRole("heading", { name: "toonhud" })
		).toBeVisible();

		// The HUD from before is one step away, and the new one is kept.
		await page.getByRole("button", { name: "toonhud: use this" }).click();
		await expect(inUse(page, "toonhud")).toBeVisible();
		await expect(
			parked(page).getByRole("heading", { name: NAME })
		).toBeVisible();
		await expect(parked(page).getByRole("listitem")).toHaveCount(2);

		await page.getByRole("button", { name: `Delete ${NAME}` }).click();
		await page
			.getByRole("alertdialog")
			.getByRole("button", { exact: true, name: "Delete" })
			.click();
		await expect(page.getByText(`Deleted ${NAME}.`)).toBeVisible();
		await expect(parked(page).getByRole("listitem")).toHaveCount(1);
		await expect(inUse(page, "toonhud")).toBeVisible();
		// A picture still on its way when the tab changes is let go.
		expect(problems.filter((p) => !p.includes("ERR_ABORTED"))).toEqual([]);
	});

	test("while TF2 runs it doesn't install, and keeps the HUD ready", async ({
		page,
	}) => {
		await open(page, "huds/builder", ["no-auto-update", "tf2-running"]);
		await build(page);
		await expect(page.getByRole("tabpanel", { name: "Install" })).toContainText(
			"TF2 is running"
		);
		await expect(page.getByText("Close TF2 to install.")).toBeVisible();
		await expect(install(page)).toBeDisabled();
		expect(
			await seriousViolations(
				page,
				"[data-slot='page-body'] [role='tabpanel']:not([hidden])"
			)
		).toEqual([]);
		await closeTf2(page);
		await expect(install(page)).toBeEnabled({ timeout: 10_000 });
		await install(page).click();
		await expect(page.getByText(TOONHUD_PARKED)).toBeVisible();
	});

	test("a step chosen beside a running TF2 shows at once", async ({ page }) => {
		await open(page, "huds/builder", ["no-auto-update"]);
		await expect(board(page)).toBeVisible({ timeout: 20_000 });
		// What lib/activity.ts sets while TF2 has the focus.
		await page.evaluate(() =>
			document.documentElement.setAttribute("data-quiet", "")
		);
		await tab(page, "Install").click();
		await expect(page.getByRole("tabpanel", { name: "Install" })).toHaveCSS(
			"opacity",
			"1"
		);
	});

	test("a HUD made here opens again, and its older version is kept", async ({
		page,
	}) => {
		await open(page, "huds/builder", ["no-auto-update"]);
		await build(page);
		await install(page).click();
		await page.getByRole("button", { name: "Open My HUDs" }).click();
		await expect(inUse(page, NAME)).toBeVisible();

		// Another HUD takes its place in the builder, which is still at its last step.
		await tab(page, "Builder").click();
		await tab(page, "Start").click();
		await page.getByRole("button", { name: /^Large Print\b/u }).click();
		await expect(nameField(page)).toHaveValue("Large Print");
		await tab(page, "My HUDs").click();
		await page
			.getByRole("button", { name: `${NAME}: edit in builder` })
			.click();
		await expect(tab(page, "Builder")).toHaveAttribute("aria-selected", "true");
		await expect(nameField(page)).toHaveValue(NAME);

		await tab(page, "Install").click();
		await expect(page.getByText(`${NAME} (older) is in use now`)).toBeVisible();
		await install(page).click();
		await page.getByRole("button", { name: "Open My HUDs" }).click();
		await expect(inUse(page, NAME)).toBeVisible();
		await expect(
			parked(page).getByRole("heading", { name: NAME })
		).toBeVisible();
	});

	test("a preset on My HUDs opens in the builder", async ({ page }) => {
		await open(page, "huds", ["no-auto-update"]);
		await page
			.getByRole("region", { name: "Build your own" })
			.getByRole("button", { name: /^Centre Stage\b/u })
			.click();
		await expect(nameField(page)).toHaveValue("Centre Stage");
	});

	test("Downloads leads to the builder", async ({ page }) => {
		await open(page, "content", ["no-auto-update"]);
		await page.getByRole("button", { name: "Build your own: open" }).click();
		await expect(tab(page, "Builder")).toHaveAttribute("aria-selected", "true");
		await expect(board(page)).toBeVisible({ timeout: 20_000 });
	});
});

for (const viewport of [
	{ height: 600, width: 900 },
	{ height: 760, width: 1180 },
]) {
	test(`builder at ${viewport.width} px: every step fits its column`, async ({
		page,
	}, info) => {
		await page.setViewportSize(viewport);
		await open(page, "huds/builder", ["no-auto-update"]);
		await expect(board(page)).toBeVisible({ timeout: 20_000 });
		const fits = async (step: string) => {
			const wide = await page
				.locator("[data-slot='page-body']")
				.evaluate((el) => el.scrollWidth - el.clientWidth);
			expect(wide, step).toBeLessThanOrEqual(1);
			await page.screenshot({
				animations: "disabled",
				path: info.outputPath(`builder-${viewport.width}-${step}.png`),
			});
		};
		for (const step of ["Start", "Look", "Install", "Elements"]) {
			await tab(page, step).click();
			await fits(step);
		}
		// The fields of a picked element, too.
		await page
			.getByRole("tabpanel", { name: "Elements" })
			.getByRole("button")
			.first()
			.click();
		await expect(page.getByText("Shown", { exact: true })).toBeVisible();
		await fits("Element");
	});
}
