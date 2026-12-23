// The sidebar's one Play button (#1505): the menu with Play, Servers and Idle
// mode, Idle mode running on the button itself, the narrow rail and the keys.
import { expect, type Page, test } from "@playwright/test";

import { open, playMenu, seriousViolations, watch } from "./helpers";

const shots = process.env.PLAY_SHOTS;
const THEMES = ["light", "dark"] as const;
const NARROW = { height: 860, width: 520 };
const SERVER = "Titan SEA #2 — Payload";

const shot = async (page: Page, name: string) => {
	if (shots) {
		await expect(page.locator("#splash")).toHaveCount(0);
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${shots}/1505-${name}.png` });
	}
};

const useTheme = (page: Page, theme: string) =>
	page.addInitScript((value) => localStorage.setItem("theme", value), theme);

const sidebar = (page: Page) => page.locator("#app-sidebar");
const play = (page: Page) =>
	sidebar(page).getByRole("button", { name: "Play Team Fortress 2" });
const idling = (page: Page) =>
	sidebar(page).getByRole("button", { name: /^Idle mode/u });
const state = (page: Page) => sidebar(page).getByRole("status");

for (const theme of THEMES) {
	test(`${theme}: Idle mode starts in the menu, shows on the button and stops there`, async ({
		page,
	}) => {
		const problems = watch(page);
		await useTheme(page, theme);
		await open(page, "home", ["no-auto-update", "signed-in"]);
		await play(page).click();
		const menu = playMenu(page);
		await expect(menu.getByRole("button", { name: /^Play/u })).toBeEnabled();
		await expect(menu.getByRole("button", { name: /^Servers/u })).toBeVisible();
		const start = menu.getByRole("button", { name: "Start Idle mode" });
		// Nothing is picked for the player.
		await expect(start).toBeDisabled();
		await menu.getByRole("radio", { name: SERVER }).check();
		await expect(start).toBeEnabled();
		await expect(menu.getByText("18/24")).toBeVisible();
		await shot(page, `${theme}-menu`);
		expect(await seriousViolations(page, "[role=dialog]")).toEqual([]);

		await start.click();
		await expect(menu).toHaveCount(0);
		await expect(state(page)).toHaveText("Idle mode");
		await expect(idling(page)).toContainText(SERVER);
		const stop = sidebar(page).getByRole("button", { name: "Stop" });
		await expect(stop).toBeVisible();
		await shot(page, `${theme}-idle-button`);

		await idling(page).click();
		await expect(menu.getByText(`Running on ${SERVER}`)).toBeVisible();
		await expect(menu.getByRole("button", { name: /^Play/u })).toBeDisabled();
		await expect(menu.getByRole("radio")).toHaveCount(0);
		await shot(page, `${theme}-idle-menu`);
		expect(await seriousViolations(page, "[role=dialog]")).toEqual([]);
		await menu.getByRole("button", { name: /^Stop Idle mode/u }).click();
		await expect(menu).toHaveCount(0);
		await expect(play(page)).toBeVisible();
		await expect(state(page)).toHaveText("");
		expect(problems).toEqual([]);
	});

	test.describe(`${theme} narrow`, () => {
		test.use({ viewport: NARROW });

		test("the rail's Play opens the same menu beside it", async ({ page }) => {
			await useTheme(page, theme);
			await open(page, "home", ["no-auto-update", "signed-in"]);
			await play(page).click();
			const menu = playMenu(page);
			await expect(menu.getByRole("radio").first()).toBeVisible();
			await shot(page, `${theme}-narrow-menu`);
			const box = await menu.boundingBox();
			const rail = await sidebar(page).boundingBox();
			expect(box?.x ?? 0).toBeGreaterThanOrEqual(rail?.width ?? 999);
			expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(520);
			expect((box?.y ?? 0) + (box?.height ?? 999)).toBeLessThanOrEqual(860);
		});

		test("Idle mode shows on the rail's Play", async ({ page }) => {
			await useTheme(page, theme);
			await open(page, "home", ["no-auto-update", "signed-in", "idle"]);
			await expect(state(page)).toHaveText("Idle mode");
			await idling(page).hover();
			await expect(page.getByRole("tooltip")).toHaveText(
				`Idle mode runs on ${SERVER}`
			);
			await shot(page, `${theme}-narrow-idle`);
			await expect(
				sidebar(page).getByRole("button", { name: "Stop" })
			).toBeVisible();
		});
	});
}

for (const theme of THEMES) {
	test(`${theme}: TF2 without text mode is said so, never "Running"`, async ({
		page,
	}) => {
		await useTheme(page, theme);
		await open(page, "home", ["no-auto-update", "signed-in", "idle-plain"]);
		await expect(idling(page)).toContainText("Not in text mode");
		await idling(page).click();
		const menu = playMenu(page);
		await expect(
			menu.getByText(/^TF2 opened without text mode/u)
		).toBeVisible();
		await expect(menu.getByText(/^Running/u)).toHaveCount(0);
		await shot(page, `${theme}-idle-plain`);
		expect(await seriousViolations(page, "[role=dialog]")).toEqual([]);
		await menu.getByRole("button", { name: "Stop TF2" }).click();
		await expect(play(page)).toBeVisible();
	});
}

for (const [scenario, label, note] of [
	["idle-no-server", "Not on a server", /without the server to join/u],
	["idle-unknown", "Text mode not checked", /can't see here whether/u],
] as const) {
	test(`${scenario}: the button, the menu and Settings say so`, async ({
		page,
	}) => {
		await open(page, "settings", ["no-auto-update", "signed-in", scenario]);
		await expect(idling(page)).toContainText(label);
		const body = page.locator("[data-slot='page-body']");
		await expect(body.getByText(label, { exact: true })).toBeVisible();
		await idling(page).click();
		const menu = playMenu(page);
		await expect(menu.getByText(label, { exact: true })).toBeVisible();
		await expect(menu.getByText(note)).toBeVisible();
		await expect(menu.getByText(/^Running/u)).toHaveCount(0);
		await shot(page, scenario);
		await menu.getByRole("button", { name: "Stop Idle mode" }).click();
		await expect(play(page)).toBeVisible();
	});
}

test("Settings and the menu show the same Idle mode", async ({ page }) => {
	await open(page, "settings", ["no-auto-update"]);
	await play(page).click();
	await playMenu(page).getByRole("radio", { name: SERVER }).check();
	await playMenu(page).getByRole("button", { name: "Start Idle mode" }).click();
	await expect(
		page
			.locator("[data-slot='page-body']")
			.getByText(`Running on ${SERVER}`, { exact: true })
	).toBeVisible();
});

test("the menu works with the keyboard", async ({ page }) => {
	await open(page, "downloads", ["no-auto-update"]);
	const menu = playMenu(page);
	await play(page).focus();
	await page.keyboard.press("Enter");
	await expect(menu.getByRole("button", { name: /^Play/u })).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(menu).toHaveCount(0);
	await expect(play(page)).toBeFocused();

	await page.keyboard.press("Enter");
	await expect(menu.getByRole("button", { name: /^Play/u })).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(menu.getByRole("button", { name: /^Servers/u })).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(menu.getByRole("radio").first()).toBeFocused();
	await page.keyboard.press("ArrowDown");
	await expect(menu.getByRole("radio", { name: SERVER })).toBeChecked();
	await page.keyboard.press("Shift+Tab");
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/#site\/servers$/u);
	await expect(menu).toHaveCount(0);
});

test("while TF2 runs, the menu can't start it or Idle mode", async ({
	page,
}) => {
	await open(page, "downloads", ["no-auto-update", "playing"]);
	await expect(state(page)).toHaveText("Playing");
	await sidebar(page)
		.getByRole("button", { name: /^Playing/u })
		.click();
	const menu = playMenu(page);
	await expect(menu.getByRole("button", { name: /^Play/u })).toBeDisabled();
	await expect(
		menu.getByText("TF2 is running. Close it to start Idle mode.")
	).toBeVisible();
	await expect(
		menu.getByRole("button", { name: "Start Idle mode" })
	).toBeDisabled();
});
