// The search over every setting in the Settings header
// (src/components/settings-search.tsx, src/lib/settings-index.ts), and the
// "New" marks of settings with the way to them (#2999,
// src/components/new-setting.tsx).
import { expect, type Page, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

/** Folder for screenshots of the page; none are taken without it. */
const SHOTS = process.env.PLAY_SHOTS;

const searchBox = (page: Page) =>
	page.getByRole("textbox", { name: "Search settings" });

test("typing narrows the page to matching settings, marked", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "settings", ["no-auto-update"]);
	const box = searchBox(page);
	await box.fill("tray");
	const results = page.locator("[data-slot='page-body']");
	await expect(
		results.getByRole("button", { name: /Close to tray/u })
	).toBeVisible();
	await expect(results.locator("mark").first()).toHaveText(/tray/iu);
	// The sections step aside while results show; nothing that does not match.
	await expect(
		page.getByRole("switch", { name: "Close to tray" })
	).toBeHidden();
	await expect(
		results.getByRole("button", { name: /Download concurrency/u })
	).toHaveCount(0);
	await expect(page.getByText(/^\d+ settings?$/u)).toBeAttached();
	expect(await seriousViolations(page)).toEqual([]);

	// Picking one goes back to the page, at that row, lit up.
	await results.getByRole("button", { name: /Close to tray/u }).click();
	await expect(box).toHaveValue("");
	const row = page.locator("#setting-close-to-tray");
	await expect(row).toBeInViewport();
	await expect(row).toHaveClass(/outline-brand/u);
	await expect(
		page.getByRole("switch", { name: "Close to tray" })
	).toBeVisible();
	expect(problems).toEqual([]);
});

test("the two columns of Settings start on one line", async ({ page }) => {
	await open(page, "settings", ["no-auto-update"]);
	const top = async (id: string) =>
		(await page.locator(`#${id}`).boundingBox())?.y ?? Number.NaN;
	const gap = async () =>
		(await top("settings-app")) - (await top("settings-game"));
	// Just wide enough for two columns, and well past it.
	for (const width of [1280, 1320, 1440]) {
		await page.setViewportSize({ height: 800, width });
		await expect.poll(gap).toBe(0);
	}
	// One column: App comes below the sections before it.
	await page.setViewportSize({ height: 800, width: 1000 });
	await expect.poll(gap).toBeGreaterThan(100);
});

test("nothing found says so and clears", async ({ page }) => {
	await open(page, "settings", ["no-auto-update"]);
	const box = searchBox(page);
	await box.fill("xyzzy");
	await expect(page.getByText("No settings match “xyzzy”")).toBeVisible();
	await page.getByRole("button", { name: "Clear search" }).first().click();
	await expect(box).toHaveValue("");
	await expect(box).toBeFocused();
	await expect(
		page.getByRole("switch", { name: "Close to tray" })
	).toBeVisible();
});

test("/ jumps to the box, Enter opens the first result, Escape clears", async ({
	page,
}) => {
	await open(page, "settings", ["no-auto-update"]);
	const box = searchBox(page);
	await page.locator("body").press("/");
	await expect(box).toBeFocused();
	await page.keyboard.type("logs");
	await page.keyboard.press("Escape");
	await expect(box).toHaveValue("");
	await page.keyboard.type("quit");
	await page.keyboard.press("Enter");
	await expect(page.locator("#setting-quit")).toBeInViewport();
	await expect(page.getByRole("button", { name: "Quit" })).toBeVisible();
});

test("Back brings the search back", async ({ page }) => {
	await open(page, "settings", ["no-auto-update"]);
	await searchBox(page).fill("theme");
	await page.getByRole("button", { name: "Downloads", exact: true }).click();
	await expect(searchBox(page)).toHaveCount(0);
	await page.goBack();
	await expect(searchBox(page)).toHaveValue("theme");
	await expect(
		page
			.locator("[data-slot='page-body']")
			.getByRole("button", { name: /Theme/u })
	).toBeVisible();
	// A fresh visit starts empty.
	await page.getByRole("button", { name: "Downloads", exact: true }).click();
	await page.getByRole("button", { exact: true, name: "Settings" }).click();
	await expect(searchBox(page)).toHaveValue("");
});

test("Which TF2 is found only when there are two", async ({ page }) => {
	await open(page, "settings", ["no-auto-update"]);
	await searchBox(page).fill("which");
	await expect(page.getByText("No settings match “which”")).toBeVisible();
	await open(page, "settings", ["no-auto-update", "mac-bottles"]);
	await searchBox(page).fill("which");
	await page
		.locator("[data-slot='page-body']")
		.getByRole("button", { name: /Which TF2/u })
		.click();
	await expect(page.getByRole("combobox", { name: "Which TF2" })).toBeVisible();
});

test("screenshots of the search and the slider", async ({ page }) => {
	test.skip(!SHOTS, "PLAY_SHOTS not set");
	await page.setViewportSize({ height: 800, width: 1280 });
	await open(page, "settings", ["no-auto-update"]);
	for (const theme of ["Light", "Dark"]) {
		await searchBox(page).fill("");
		await page.getByRole("button", { exact: true, name: theme }).click();
		await page.screenshot({
			animations: "disabled",
			path: `${SHOTS}/settings-slider-${theme.toLowerCase()}.png`,
		});
		await searchBox(page).fill("down");
		await page.screenshot({
			animations: "disabled",
			path: `${SHOTS}/settings-search-${theme.toLowerCase()}.png`,
		});
	}
});

/** A player who has seen none of the new settings, while they are new. */
const NEW_MOCKS = ["no-auto-update", "signed-in", "new-settings"];
const NEW_DAY = new Date("2026-12-28T12:00:00Z");

const accountButton = (page: Page) =>
	page.getByRole("button", { name: /^Account menu for /u });
const markOf = (page: Page, key: string) =>
	page.locator(`#setting-${key} [data-new-badge]`);
/** The mark beside a section's title. */
const sectionMark = (page: Page, id: string) => page.locator(`#${id} + span`);
const downloadsRow = (page: Page) =>
	page
		.getByRole("navigation", { name: "Pages" })
		.getByRole("button", { name: "Downloads" });

const inStorage = (page: Page, kind: "account" | "window") =>
	page.evaluate(
		(one) =>
			(one === "account"
				? sessionStorage.getItem("mock:seen-badges")
				: localStorage.getItem("titan:seen-badges")) ?? "",
		kind
	);

test("a new setting is marked on the way, its section and its row until it was seen", async ({
	page,
}) => {
	test.slow();
	const problems = watch(page);
	await page.clock.setFixedTime(NEW_DAY);
	await open(page, "home", NEW_MOCKS);
	await expect(downloadsRow(page)).toContainText("New inside");
	await expect(accountButton(page)).toContainText("New inside");
	await accountButton(page).click();
	const entry = page.getByRole("menuitem", { name: "Settings" });
	await expect(entry).toContainText("New");
	await entry.click();

	await expect(sectionMark(page, "settings-game")).toHaveText("New");
	await expect(sectionMark(page, "settings-app")).toHaveText("New");
	await expect(sectionMark(page, "settings-content")).toHaveCount(0);
	await expect(markOf(page, "launch-options")).toHaveCount(0);
	await expect(markOf(page, "idle-mode")).toHaveText("New");
	expect(await seriousViolations(page)).toEqual([]);

	// The search names it too, for a setting that was not read yet.
	await searchBox(page).fill("seasonal");
	const found = page
		.locator("[data-slot='page-body']")
		.getByRole("button", { name: /^Seasonal effects/u });
	await expect(found.locator("[data-new-badge]")).toHaveText("New");
	await searchBox(page).fill("");

	// Read: the mark stays while the page is open, and is gone the next time.
	await page.locator("#setting-idle-mode").scrollIntoViewIfNeeded();
	await expect
		.poll(() => inStorage(page, "window"), { timeout: 15_000 })
		.toContain("l-idle-mode");
	await expect(markOf(page, "idle-mode")).toHaveText("New");
	await expect
		.poll(() => inStorage(page, "account"), { timeout: 15_000 })
		.toContain("l-idle-mode");
	await page.reload();
	await expect(markOf(page, "seasonal-effects")).toHaveText("New");
	await expect(markOf(page, "idle-mode")).toHaveCount(0);

	// The account knows it as well: another computer has no mark either.
	await page.evaluate(() => localStorage.removeItem("titan:seen-badges"));
	await page.reload();
	await expect(markOf(page, "seasonal-effects")).toHaveText("New");
	await expect(markOf(page, "idle-mode")).toHaveCount(0);
	expect(problems).toEqual([]);
});

test("somebody who opens the launcher for the first time sees no New marks", async ({
	page,
}) => {
	await page.clock.setFixedTime(NEW_DAY);
	await open(page, "settings", ["no-auto-update"]);
	await expect
		.poll(() =>
			page.evaluate(() => localStorage.getItem("titan:first-visit") ?? "")
		)
		.toBe(String(NEW_DAY.getTime()));
	await expect(
		page.getByRole("button", { exact: true, name: "Settings" })
	).toBeVisible();
	await expect(markOf(page, "idle-mode")).toHaveCount(0);
});

for (const theme of ["light", "dark"]) {
	const start = async (page: Page) => {
		await page.clock.setFixedTime(NEW_DAY);
		await page.addInitScript(
			(value) => localStorage.setItem("theme", value),
			theme
		);
	};
	const shot = async (page: Page, what: string) => {
		// Menus and drawers slide in.
		await page.waitForTimeout(400);
		await page.screenshot({
			animations: "disabled",
			path: `${SHOTS}/new-marks-${what}-${theme}.png`,
		});
	};

	test(`pictures of the New marks, ${theme}`, async ({ page }) => {
		test.skip(!SHOTS, "PLAY_SHOTS not set");
		test.slow();
		await page.setViewportSize({ height: 800, width: 1280 });
		await start(page);
		await open(page, "home", NEW_MOCKS);
		await expect(accountButton(page)).toContainText("New inside");
		await shot(page, "sidebar");
		await accountButton(page).click();
		await expect(
			page.getByRole("menuitem", { name: "Settings" })
		).toContainText("New");
		await shot(page, "menu");
		await page.keyboard.press("Escape");

		// Under 768 px the sidebar is a rail of icons.
		await page.setViewportSize({ height: 700, width: 640 });
		await shot(page, "rail");
		await page.setViewportSize({ height: 800, width: 1280 });

		await open(page, "downloads", NEW_MOCKS);
		await expect(
			page.getByRole("heading", { level: 3, name: /^Game settings/u })
		).toContainText("New");
		await page
			.getByRole("heading", { level: 3, name: /^Game settings/u })
			.scrollIntoViewIfNeeded();
		await shot(page, "downloads");

		await open(page, "settings", NEW_MOCKS);
		await expect(markOf(page, "idle-mode")).toHaveText("New");
		await shot(page, "settings");
		await searchBox(page).fill("season");
		await expect(
			page.locator("[data-slot='page-body'] li [data-new-badge]").first()
		).toBeVisible();
		await shot(page, "search");

		await open(page, "downloads/game-settings", NEW_MOCKS);
		await expect(
			page.getByRole("heading", { level: 1, name: "Game settings" })
		).toBeVisible();
		await expect(page.locator(".dl-panel [data-new-badge]").first()).toHaveText(
			"New"
		);
		await shot(page, "game-settings");
	});

	test.describe(`phone, ${theme}`, () => {
		test.use({ hasTouch: true, viewport: { height: 844, width: 390 } });

		test(`pictures of the New marks in the account drawer, ${theme}`, async ({
			page,
		}) => {
			test.skip(!SHOTS, "PLAY_SHOTS not set");
			await start(page);
			// The sidebar fills a window this narrow: `open` can't see the title.
			await page.goto(`/?mock=${NEW_MOCKS.join(",")}#downloads`);
			await expect(accountButton(page)).toContainText("New inside");
			await accountButton(page).tap();
			await expect(
				page
					.getByRole("dialog", { name: "Account" })
					.getByRole("button", { name: /^Settings/u })
			).toContainText("New");
			await shot(page, "phone-drawer");
		});
	});
}
