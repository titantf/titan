// PLAY (its menu: play-menu.spec.ts), PLAYING and Stop (issue #722) in the
// sidebar and on Home, the TF2 status in their tooltip on mouse and touch, and the theme in the account
// menu: a dropdown on a computer, a drawer in a phone-wide window.
import { expect, type Page, test } from "@playwright/test";

import { open, playMenu, seriousViolations, startTf2, watch } from "./helpers";

const shots = process.env.PLAY_SHOTS;
const THEMES = ["light", "dark"] as const;

const shot = async (page: Page, name: string) => {
	if (shots) {
		await expect(page.locator("#splash")).toHaveCount(0);
		await page.screenshot({ path: `${shots}/722-${name}.png` });
	}
};

const sidebar = (page: Page) =>
	page.getByRole("complementary", { name: "Sidebar" });
const play = (page: Page) =>
	sidebar(page).getByRole("button", { name: "Play Team Fortress 2" });
/** Play in the menu the sidebar's button opens (#1505). */
const menuPlay = (page: Page) =>
	playMenu(page).getByRole("button", { name: /^Play/u });
const playing = (page: Page) => sidebar(page).getByRole("status");
const stop = (page: Page) =>
	sidebar(page).getByRole("button", { name: "Stop" });

const useTheme = (page: Page, theme: string) =>
	page.addInitScript((value) => localStorage.setItem("theme", value), theme);

/** A finger on the middle of the element, as the browser reports it. */
async function touch(
	page: Page,
	box: { height: number; width: number; x: number; y: number } | null
) {
	if (!box) {
		throw new Error("nothing to touch");
	}
	const client = await page.context().newCDPSession(page);
	await client.send("Input.dispatchTouchEvent", {
		touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
		type: "touchStart",
	});
	return () =>
		client.send("Input.dispatchTouchEvent", {
			touchPoints: [],
			type: "touchEnd",
		});
}

for (const theme of THEMES) {
	test(`${theme}: PLAY, then PLAYING with Stop, then PLAY again`, async ({
		page,
	}) => {
		const problems = watch(page);
		await useTheme(page, theme);
		await open(page, "home", ["no-auto-update", "signed-in"]);
		const hero = page.getByRole("region", { exact: true, name: "Play" });
		await shot(page, `${theme}-closed`);
		await startTf2(page);
		await expect(playing(page)).toHaveText("Playing");
		await expect(hero.getByRole("heading", { name: "In game" })).toBeVisible();
		await expect(hero.getByText("Playing", { exact: true })).toBeVisible();
		await expect(play(page)).toHaveCount(0);
		await shot(page, `${theme}-running`);
		expect(await seriousViolations(page)).toEqual([]);
		// One press closes it for both buttons.
		await stop(page).click();
		await expect(hero.getByText("Closing")).toBeVisible();
		await expect(hero.getByRole("button", { name: "Stop" })).toBeDisabled();
		await expect(play(page)).toBeVisible();
		await expect(
			hero.getByRole("button", { exact: true, name: "Play" })
		).toBeEnabled();
		expect(problems).toEqual([]);
	});
}

test("TF2 already runs, also after moving between pages", async ({ page }) => {
	await open(page, "downloads", ["no-auto-update", "playing"]);
	await expect(stop(page)).toBeVisible();
	await sidebar(page).getByRole("button", { name: "Settings" }).first().click();
	await expect(stop(page)).toBeVisible();
});

test("Stop says why when TF2 can't be closed", async ({ page }) => {
	await open(page, "downloads", ["no-auto-update", "stop-refused"]);
	await stop(page).click();
	await expect(page.getByText(/TF2 runs as administrator/u)).toBeVisible();
	await expect(stop(page)).toBeEnabled();
});

test("no Stop where the system has none", async ({ page }) => {
	await open(page, "downloads", ["no-auto-update", "playing", "no-stop"]);
	await expect(playing(page)).toHaveText("Playing");
	await expect(stop(page)).toHaveCount(0);
});

test("the TF2 status is PLAY's tooltip, not a line in the sidebar", async ({
	page,
}) => {
	await open(page, "downloads", ["no-auto-update"]);
	await expect(sidebar(page).getByText(/patch/u)).toHaveCount(0);
	await play(page).hover();
	await expect(page.getByRole("tooltip")).toHaveText(/^TF2 · patch \d+$/u);
	await shot(page, "tooltip");
});

test.describe("touch", () => {
	test.use({ hasTouch: true, viewport: { height: 1180, width: 820 } });

	test("holding PLAY shows the status and doesn't open its menu; a tap does", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		const release = await touch(page, await play(page).boundingBox());
		await expect(page.getByRole("tooltip")).toHaveText(/^TF2 · patch/u);
		await shot(page, "ipad-tooltip");
		await release();
		await expect(page.getByRole("tooltip")).toHaveCount(0);
		await page.waitForTimeout(1500);
		await expect(menuPlay(page)).toHaveCount(0);
		await play(page).tap();
		await menuPlay(page).tap();
		await expect(stop(page)).toBeVisible();
		await shot(page, "ipad-running");
	});
});

for (const theme of THEMES) {
	test(`${theme}: the account menu holds the theme and stays open`, async ({
		page,
	}) => {
		await useTheme(page, theme);
		await open(page, "downloads", ["no-auto-update", "signed-in"]);
		await expect(
			sidebar(page).getByRole("button", { name: "Toggle theme" })
		).toHaveCount(0);
		await page.getByRole("button", { name: /^Account menu for /u }).click();
		const menu = page.getByRole("menu");
		await expect(menu.getByRole("menuitemradio")).toHaveCount(3);
		await page.waitForTimeout(400);
		await shot(page, `${theme}-account-menu`);
		expect(await seriousViolations(page, "[role=menu]")).toEqual([]);
		const other = theme === "dark" ? "light" : "dark";
		await menu
			.getByRole("menuitemradio", {
				name: other === "dark" ? "Dark" : "Light",
			})
			.click();
		await expect(page.locator("html")).toHaveClass(new RegExp(other, "u"));
		await expect(menu).toBeVisible();
	});

	test.describe(`${theme} phone`, () => {
		test.use({ hasTouch: true, viewport: { height: 844, width: 390 } });

		test("the account menu is a drawer of half the screen", async ({
			page,
		}) => {
			await useTheme(page, theme);
			// The sidebar fills a window this narrow, so `open` can't wait for the page title.
			await page.goto("/?mock=no-auto-update,signed-in#downloads");
			await page.getByRole("button", { name: /^Account menu for /u }).tap();
			const sheet = page.getByRole("dialog", { name: "Account" });
			await expect(
				sheet.getByRole("button", { exact: true, name: "Settings" })
			).toBeVisible();
			await page.waitForTimeout(400);
			const box = await sheet.boundingBox();
			expect(box?.height ?? 999).toBeLessThanOrEqual(844 * 0.62);
			expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThanOrEqual(830);
			await shot(page, `${theme}-phone-account`);
			const group = sheet.getByRole("group", { name: "Theme" });
			await group.getByRole("button", { name: "System" }).tap();
			await expect(
				group.getByRole("button", { name: "System" })
			).toHaveAttribute("aria-pressed", "true");
			await sheet.getByRole("button", { exact: true, name: "Settings" }).tap();
			await expect(page).toHaveURL(/#settings$/u);
			await expect(sheet).toHaveCount(0);
		});
	});
}
