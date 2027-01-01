// The Installations page (issue #721): what each folder of tf/custom is, and a
// file tree per folder that is read when its row is opened.
import { expect, type Page, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const shots = process.env.PLAY_SHOTS;
const THEMES = ["light", "dark"] as const;
const SIZES = [
	["desktop", 1280, 800],
	["ipad", 1024, 768],
	["small", 900, 600],
] as const;
/** At this width the sidebar covers the page: only the pictures need it gone. */
const NO_SIDEBAR = 'aside[aria-label="Sidebar"] { display: none !important }';

const shot = async (page: Page, name: string) => {
	if (shots) {
		// The start screen has faded out, and the branches are drawn.
		await expect(page.locator("#splash")).toHaveCount(0);
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${shots}/721-${name}.png` });
	}
};

const useTheme = (page: Page, theme: string) =>
	page.addInitScript((value) => localStorage.setItem("theme", value), theme);

/** The button that opens an entry's files; its name starts with the entry's. */
const row = (page: Page, name: string) =>
	page.locator("tbody button[aria-expanded]").filter({
		has: page.locator(`[title="${name}"]`),
	});
const tree = (page: Page, name: string) =>
	page.getByRole("navigation", { name: `Files in ${name}` });

const fitsWindow = (page: Page) =>
	page.evaluate(
		() => document.documentElement.scrollWidth <= window.innerWidth
	);

for (const theme of THEMES) {
	for (const [size, width, height] of SIZES) {
		test(`${theme} ${size}: a folder opens into its files`, async ({
			page,
		}) => {
			const problems = watch(page);
			await useTheme(page, theme);
			await page.setViewportSize({ height, width });
			await open(page, "custom", ["no-auto-update", "old-mysthud"]);
			await expect(
				page.getByRole("heading", { level: 1, name: "Installations" })
			).toBeVisible();
			await expect(row(page, "temp")).toBeVisible();
			await shot(page, `${theme}-${size}-closed`);

			// The switch keeps clear of the arrow beside it.
			const toggle = await page
				.getByRole("switch", { exact: true, name: "Disable temp" })
				.boundingBox();
			const name = await row(page, "temp").boundingBox();
			expect(
				(name?.x ?? 0) - ((toggle?.x ?? 0) + (toggle?.width ?? 0))
			).toBeGreaterThanOrEqual(8);

			// Closed at first, all of them.
			await expect(page.locator('tbody [aria-expanded="true"]')).toHaveCount(0);
			await row(page, "temp").click();
			await expect(row(page, "temp")).toHaveAttribute("aria-expanded", "true");
			const files = tree(page, "temp");
			await expect(files.getByText("readme.txt")).toBeVisible();
			await expect(files.getByText("hud backup/resource/ui")).toBeVisible();
			await expect(page.getByText("12 files in tf/custom/temp")).toBeVisible();
			expect(await fitsWindow(page)).toBe(true);
			expect(await seriousViolations(page)).toEqual([]);
			await row(page, "temp").evaluate((el) =>
				el.scrollIntoView({ block: "center" })
			);
			await shot(page, `${theme}-${size}-temp`);

			await row(page, "temp").click();
			await expect(files).toHaveCount(0);
			expect(problems).toEqual([]);
		});
	}
}

test("every row says what the entry is", async ({ page }) => {
	await open(page, "custom", ["no-auto-update", "old-mysthud"]);
	await expect(row(page, "titan-core")).toContainText(
		"Titan Core from Downloads · 812 files"
	);
	await expect(row(page, "titan-mysthud")).toContainText(
		"mysthud from Downloads · 636 files"
	);
	await expect(row(page, "temp")).toContainText("Added by hand · 12 files");
	await expect(row(page, "hitsounds_dir.vpk")).toContainText(
		"Added by hand · VPK in 2 parts"
	);
	// A lone file has nothing to open.
	const cache = page
		.getByRole("row")
		.filter({ hasText: "hitsounds_dir.vpk.sound.cache" });
	await expect(cache).toContainText("Made by TF2");
	await expect(
		cache.getByRole("button", { name: /^hitsounds_dir\.vpk\.sound\.cache/u })
	).toHaveCount(0);
	// What Downloads installed is uninstalled there; the rest can go here.
	await expect(
		page.getByRole("button", { name: "Delete titan-mysthud" })
	).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Delete temp" })).toBeVisible();
});

test("a VPK shows the files inside it", async ({ page }) => {
	await open(page, "custom", ["no-auto-update"]);
	await row(page, "hitsounds_dir.vpk").click();
	await expect(
		page.getByText("2 files inside tf/custom/hitsounds_dir.vpk")
	).toBeVisible();
	await expect(
		tree(page, "hitsounds_dir.vpk").getByText("killsound.wav")
	).toBeVisible();
});

test("a large folder: search, and it is all there after another page", async ({
	page,
}) => {
	await open(page, "custom", ["no-auto-update"]);
	await page.getByLabel("Filter entries").fill("titan");
	await row(page, "titan-core").click();
	const files = tree(page, "titan-core");
	const folder = files.getByRole("button", { name: /^sound\/titan\/music/u });
	await folder.click();
	await expect(folder).toHaveAttribute("aria-expanded", "true");

	await page.getByRole("button", { exact: true, name: "Settings" }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: "Settings" })
	).toBeVisible();
	await page
		.getByRole("button", { exact: true, name: "Installations" })
		.click();
	await expect(page.getByLabel("Filter entries")).toHaveValue("titan");
	await expect(folder).toHaveAttribute("aria-expanded", "true");

	const search = page.getByLabel("Search files in titan-core");
	await search.fill("music core_006");
	await expect(files.getByText("core_006.mp3")).toBeVisible();
	await shot(page, "search");
	await search.fill("nothing like this");
	await expect(
		page.getByText('No file matches "nothing like this".')
	).toBeVisible();
	await search.fill("");
	await expect(folder).toHaveAttribute("aria-expanded", "true");
});

test("turning an open folder off keeps it open", async ({ page }) => {
	await open(page, "custom", ["no-auto-update"]);
	await row(page, "temp").click();
	await expect(tree(page, "temp")).toBeVisible();
	await page.getByRole("switch", { name: "Disable temp" }).click();
	await expect(page.getByRole("switch", { name: "Enable temp" })).toBeVisible();
	await expect(row(page, "temp")).toHaveAttribute("aria-expanded", "true");
	await expect(
		page.getByText("12 files in tf/custom_disabled/temp")
	).toBeVisible();
});

test("the keyboard stays on the switch it turned", async ({ page }) => {
	await open(page, "custom", ["no-auto-update"]);
	await page.getByRole("switch", { name: "Disable temp" }).focus();
	await page.keyboard.press("Space");
	const off = page.getByRole("switch", { name: "Enable temp" });
	await expect(off).toBeFocused();
	await page.keyboard.press("Space");
	await expect(
		page.getByRole("switch", { name: "Disable temp" })
	).toBeFocused();
});

test("a folder that can't be read says so and can be tried again", async ({
	page,
}) => {
	await open(page, "custom", ["no-auto-update", "files-error"]);
	await row(page, "temp").click();
	const alert = page.getByRole("alert");
	await expect(alert).toContainText("Couldn't list the files.");
	await shot(page, "error");
	await alert.getByRole("button", { name: "Try again" }).click();
	await expect(tree(page, "temp").getByText("readme.txt")).toBeVisible();
	await expect(alert).toHaveCount(0);
});

// The launcher's window is never this narrow; the browser build can be.
test("phone width: the row keeps its facts and Delete asks in a drawer", async ({
	browser,
}) => {
	const context = await browser.newContext({
		hasTouch: true,
		isMobile: true,
		viewport: { height: 844, width: 390 },
	});
	const page = await context.newPage();
	await page.goto("/?mock=no-auto-update#custom");
	await expect(row(page, "temp")).toBeAttached();
	await page.addStyleTag({ content: NO_SIDEBAR });
	await row(page, "temp").tap();
	await expect(tree(page, "temp").getByText("readme.txt")).toBeVisible();
	await expect(row(page, "temp")).toContainText("Other · 17.9 MB");
	await row(page, "temp").evaluate((el) =>
		el.scrollIntoView({ block: "center" })
	);
	await shot(page, "phone-row");
	await page.getByRole("button", { name: "Delete temp" }).tap();
	const question = page.getByRole("alertdialog");
	await expect(question).toContainText(
		"This permanently removes 12 files (17.9 MB) from tf/custom."
	);
	await shot(page, "phone-delete");
	const box = await question.boundingBox();
	// The drawer sits on the bottom edge, inset like every other sheet.
	expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThanOrEqual(830);
	await question.getByRole("button", { name: "Delete" }).tap();
	await expect(row(page, "temp")).toHaveCount(0);
	await context.close();
});
