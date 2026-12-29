// The sidebar's one Play button (#1505): the menu with Play, Servers and Idle
// mode, Idle mode running on the button itself, the narrow rail and the keys.
import { expect, type Page, test } from "@playwright/test";

import { open, playMenu, seriousViolations, watch } from "./helpers";

const shots = process.env.PLAY_SHOTS;
const THEMES = ["light", "dark"] as const;
const NARROW = { height: 860, width: 520 };
const SERVER = "Titan SEA #2 — Payload";
const AUTO_SERVER = "Titan SEA #3 — MvM";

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

	test(`${theme}: Auto starts in the menu and says where it is and why`, async ({
		page,
	}) => {
		const problems = watch(page);
		await useTheme(page, theme);
		await open(page, "home", ["no-auto-update", "signed-in"]);
		await play(page).click();
		const menu = playMenu(page);
		await menu.getByRole("radio", { name: /^Auto/u }).check();
		await shot(page, `${theme}-auto-pick`);
		expect(await seriousViolations(page, "[role=dialog]")).toEqual([]);
		await menu.getByRole("button", { name: "Start Idle mode" }).click();
		await expect(idling(page)).toContainText(AUTO_SERVER);

		await idling(page).click();
		await expect(menu.getByText(`Running on ${AUTO_SERVER}`)).toBeVisible();
		await expect(menu.getByText(/^\+40% Time Played XP/u)).toBeVisible();
		await expect(
			menu.getByText("This server still needs players.")
		).toBeVisible();
		await shot(page, `${theme}-auto-running`);
		expect(await seriousViolations(page, "[role=dialog]")).toEqual([]);
		await menu.getByRole("button", { name: /^Stop Idle mode/u }).click();
		await expect(play(page)).toBeVisible();
		// The pick is kept for the next start.
		await play(page).click();
		await expect(menu.getByRole("radio", { name: /^Auto/u })).toBeChecked();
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

for (const [scenario, label, note] of [
	["idle-no-server", "Not on a server", /without the server to join/u],
	["idle-unknown", "Server not checked", /can't see here whether/u],
	["idle-late", "Waiting for Steam", /Check Steam for a message/u],
	["idle-not-joined", "Not on a server yet", /hasn't joined the server/u],
	["idle-left", "No longer on a server", /left the server/u],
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
		expect(await seriousViolations(page, "[role=dialog]")).toEqual([]);
		// Exact: the Play row above says "Stop Idle mode first".
		await menu
			.getByRole("button", { exact: true, name: "Stop Idle mode" })
			.click();
		await expect(play(page)).toBeVisible();
	});
}

for (const scenario of ["idle-starting", "idle-late"]) {
	test(`${scenario}: Home starts nothing beside Idle mode's start, Stop ends it`, async ({
		page,
	}) => {
		await open(page, "home", ["no-auto-update", "signed-in", scenario]);
		const hero = page.getByRole("region", { exact: true, name: "Play" });
		const servers = page.getByRole("region", { name: "Live servers" });
		const starts = [
			hero.getByRole("button", { exact: true, name: "Play" }),
			hero.getByRole("button", { name: /^Quick connect/u }),
			servers.getByRole("button", { name: /^Connect to/u }).first(),
		];
		for (const button of starts) {
			await expect(button).toBeDisabled();
			await expect(button).toHaveAttribute("title", "Stop Idle mode first");
		}
		await expect(
			sidebar(page).getByRole("button", { exact: true, name: "Stop" })
		).toBeEnabled();
		await idling(page).click();
		await shot(page, `${scenario}-stop`);
		await playMenu(page)
			.getByRole("button", { exact: true, name: "Stop Idle mode" })
			.click();
		for (const button of starts) {
			await expect(button).toBeEnabled();
		}
	});
}

test("a join that failed is one click to try again", async ({ page }) => {
	await open(page, "downloads", [
		"no-auto-update",
		"signed-in",
		"idle-not-joined",
	]);
	await idling(page).click();
	const menu = playMenu(page);
	await expect(menu.getByRole("radio", { name: SERVER })).toBeChecked();
	await menu.getByRole("button", { name: "Try again" }).click();
	await expect(menu).toHaveCount(0);
	await expect(idling(page)).toContainText(SERVER);
	await idling(page).click();
	await expect(menu.getByText(`Running on ${SERVER}`)).toBeVisible();
	await expect(menu.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("on its way to the server it says so", async ({ page }) => {
	await open(page, "downloads", ["no-auto-update", "idle-joining"]);
	await idling(page).click();
	await expect(playMenu(page).getByText(`Joining ${SERVER}`)).toBeVisible();
});

test("a full server can't be picked", async ({ page }) => {
	await open(page, "downloads", ["no-auto-update"]);
	await play(page).click();
	const menu = playMenu(page);
	await expect(menu.getByRole("radio", { name: /#1/u })).toBeDisabled();
	await expect(menu.getByText("Full", { exact: true })).toBeVisible();
	await expect(menu.getByRole("radio", { name: SERVER })).toBeEnabled();
});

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

test("Auto needs an account", async ({ page }) => {
	await open(page, "downloads", ["no-auto-update"]);
	await play(page).click();
	const menu = playMenu(page);
	await expect(menu.getByRole("radio", { name: /^Auto/u })).toBeDisabled();
	await expect(menu.getByText("Sign in to use it")).toBeVisible();
	await expect(menu.getByRole("radio", { name: SERVER })).toBeEnabled();
});

test("Settings shows what Auto does", async ({ page }) => {
	await open(page, "settings", ["no-auto-update", "signed-in", "idle-auto"]);
	const body = page.locator("[data-slot='page-body']");
	await expect(
		body.getByText(`Running on ${AUTO_SERVER}`, { exact: true })
	).toBeVisible();
	await expect(body.getByText(/^\+40% Time Played XP/u)).toBeVisible();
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
	// Tab only finds the servers once they have loaded.
	await expect(menu.getByRole("radio", { name: /#1/u })).toBeVisible();
	await page.keyboard.press("Tab");
	await expect(menu.getByRole("button", { name: /^Servers/u })).toBeFocused();
	await page.keyboard.press("Tab");
	// Signed out, Auto is off, and #1 is full: the first free server is next.
	await expect(menu.getByRole("radio", { name: SERVER })).toBeFocused();
	await page.keyboard.press("Space");
	await expect(menu.getByRole("radio", { name: SERVER })).toBeChecked();
	await page.keyboard.press("Shift+Tab");
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/#site\/servers$/u);
	await expect(menu).toHaveCount(0);
});

test("Idle mode takes over a TF2 that is open, and Stop leaves it open", async ({
	page,
}) => {
	await open(page, "downloads", ["no-auto-update", "playing"]);
	await expect(state(page)).toHaveText("Playing");
	await sidebar(page)
		.getByRole("button", { name: /^Playing/u })
		.click();
	const menu = playMenu(page);
	await expect(menu.getByRole("button", { name: /^Play/u })).toBeDisabled();
	await expect(menu.getByText(/^TF2 is open\./u)).toBeVisible();
	await menu.getByRole("radio", { name: SERVER }).check();
	await shot(page, "take-over");
	await menu.getByRole("button", { name: "Start Idle mode" }).click();
	await expect(state(page)).toHaveText("Idle mode");
	await idling(page).click();
	await expect(menu.getByText(`Running on ${SERVER}`)).toBeVisible();
	await expect(menu.getByText("Stop leaves TF2 open.")).toBeVisible();
	await shot(page, "taken-over");
	await menu.getByRole("button", { name: /^Stop Idle mode/u }).click();
	await expect(state(page)).toHaveText("Playing");
});

test("where the launcher can't minimize TF2, it has to be closed first", async ({
	page,
}) => {
	await open(page, "downloads", ["no-auto-update", "playing", "no-stop"]);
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
