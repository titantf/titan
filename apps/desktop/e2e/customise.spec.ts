// The sidebar's Customise mode (issues #569, #849 and #1635) against the
// browser mock.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const menuOf = (page: Page) => page.getByRole("menu");
const rowsOf = (page: Page) => menuOf(page).getByRole("menuitem");
const navOf = (page: Page) => page.getByRole("navigation", { name: "Pages" });
/** The player's rows by name; the arrow at a row's end (#1545) is not a row,
 *  and Search above them (#819) is not theirs to move. */
const navLabels = (page: Page) =>
	navOf(page)
		.locator("button:not(.rail-chevron):not([aria-keyshortcuts])")
		.allInnerTexts();
const customiseOf = (page: Page) =>
	page.getByRole("region", { name: "Customise sidebar" });
/** The rows of one menu in Customise mode, top to bottom. */
const customiseOrder = (page: Page, menu = "Sidebar") =>
	customiseOf(page)
		.getByRole("region", { exact: true, name: menu })
		.locator("[data-row]")
		.evaluateAll((rows) => rows.map((r) => r.getAttribute("data-row")));

// The launcher's own seven rows (#1672), signed in or not.
const DEFAULT = [
	"home",
	"chat",
	"feed",
	"downloads",
	"huds",
	"custom",
	"studio",
];

async function dragTo(page: Page, grip: Locator, y: number, aside = 0) {
	// A small window shows part of the list: a player scrolls to the row first.
	await grip.scrollIntoViewIfNeeded();
	const box = await grip.boundingBox();
	if (!box) {
		throw new Error("no grip");
	}
	const x = box.x + box.width / 2;
	await page.mouse.move(x, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(x + aside, y, { steps: 6 });
}

test.describe("customise the sidebar", () => {
	test("Hide and Move from an item's menu are saved", async ({ page }) => {
		await open(page, "downloads", ["no-auto-update"]);
		const item = (name: string) =>
			navOf(page).getByRole("button", { exact: true, name });
		await item("Feed").click({ button: "right" });
		await rowsOf(page).filter({ hasText: "Hide" }).click();
		await expect(item("Feed")).toHaveCount(0);
		await item("Installations").focus();
		for (let step = 0; step < DEFAULT.length - 1; step += 1) {
			await page.keyboard.press("Alt+ArrowUp");
		}
		await expect(item("Installations")).toBeFocused();
		expect((await navLabels(page))[0]).toBe("Installations");
		await page.waitForLoadState("networkidle");
		await page.reload();
		await expect(navOf(page)).toBeVisible();
		expect((await navLabels(page))[0]).toBe("Installations");
		await expect(item("Feed")).toHaveCount(0);
		// The open page can't be hidden.
		await item("Downloads").click({ button: "right" });
		await expect(rowsOf(page).filter({ hasText: "Hide" })).toHaveAttribute(
			"aria-disabled",
			"true"
		);
	});

	test("drag to the top, the middle and the very end", async ({ page }) => {
		const problems = watch(page);
		// Shorter than the window gets by hand, so the list has to scroll.
		await page.setViewportSize({ height: 480, width: 900 });
		await open(page, "settings", ["no-auto-update"]);
		await page.getByRole("button", { name: "Customise sidebar" }).click();
		await expect(customiseOf(page)).toBeVisible();
		expect(await customiseOrder(page)).toEqual(DEFAULT);
		expect(await seriousViolations(page)).toEqual([]);

		// At this size the list is taller than its box, so a row held at the
		// box's edge has to scroll it on to reach the first and the last spot.
		const scroller = customiseOf(page).locator("[data-row-scroll]");
		const view = await scroller.boundingBox();
		if (!view) {
			throw new Error("no list");
		}
		const above = () => scroller.evaluate((el) => el.scrollTop);
		const below = () =>
			scroller.evaluate(
				(el) => el.scrollHeight - el.clientHeight - el.scrollTop
			);
		expect(await below()).toBeGreaterThan(1);
		const grip = (id: string) => page.locator(`[data-row="${id}"] [data-grip]`);
		await dragTo(page, grip("feed"), view.y + 4);
		await expect.poll(above).toBe(0);
		await expect(page.locator('[data-part="landing"]')).toBeVisible();
		await page.mouse.up();
		await expect(page.locator('[data-part="landing"]')).toHaveCount(0);
		expect((await customiseOrder(page))[0]).toBe("feed");

		await dragTo(page, grip("feed"), view.y + view.height - 4);
		await expect.poll(below).toBeLessThanOrEqual(1);
		await page.mouse.up();
		expect((await customiseOrder(page)).at(-1)).toBe("feed");

		await page.getByRole("button", { name: "Reset" }).click();
		expect(await customiseOrder(page)).toEqual(DEFAULT);
		await expect(page.getByRole("button", { name: "Reset" })).toBeDisabled();
		await page.getByRole("button", { name: "Done" }).click();
		await expect(customiseOf(page)).toHaveCount(0);
		expect(problems).toEqual([]);
	});

	test("an item moves from the account menu to the sidebar and back", async ({
		page,
	}) => {
		const problems = watch(page);
		await page.setViewportSize({ height: 1000, width: 900 });
		await open(page, "downloads", ["no-auto-update", "signed-in"]);
		const account = page.getByRole("button", { name: /^Account menu for /u });
		const row = (name: string) =>
			page.getByRole("menuitem", { exact: true, name });
		await account.click();
		await row("Customise sidebar").click();
		const menu = await customiseOrder(page, "Account menu");
		expect(menu).toEqual(["menu.account", "menu.profile", "menu.settings"]);
		await expect(
			page.getByRole("button", { name: "Hide Settings" })
		).toHaveCount(0);

		// Dragged by its name to the top of the sidebar: held at the list's edge,
		// it scrolls the list on to its first spot.
		const scroller = customiseOf(page).locator("[data-row-scroll]");
		const view = await scroller.boundingBox();
		if (!view) {
			throw new Error("no list");
		}
		const settings = page.locator('[data-row="menu.settings"]');
		await dragTo(page, settings, view.y + 4);
		await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
		await expect(page.locator('[data-part="landing"]')).toBeVisible();
		await page.mouse.up();
		expect(await customiseOrder(page)).toEqual(["menu.settings", ...DEFAULT]);
		expect(await customiseOrder(page, "Account menu")).toEqual(
			menu.slice(0, -1)
		);
		expect(await seriousViolations(page)).toEqual([]);
		await page.getByRole("button", { name: "Done" }).click();

		// Both menus show it at once, and the row opens its page.
		await account.click();
		await expect(row("Profile")).toBeVisible();
		await expect(row("Settings")).toHaveCount(0);
		await page.keyboard.press("Escape");
		await navOf(page).getByRole("button", { name: "Settings" }).click();
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Settings"
		);

		await account.click();
		await row("Customise sidebar").click();
		await page.getByRole("button", { name: "Reset" }).click();
		expect(await customiseOrder(page)).toEqual(DEFAULT);
		expect(await customiseOrder(page, "Account menu")).toEqual(menu);
		expect(problems).toEqual([]);
	});

	test("subitems: out, under another item and hidden, by drag, key and menu (#849)", async ({
		page,
	}) => {
		const problems = watch(page);
		await page.setViewportSize({ height: 1000, width: 900 });
		await open(page, "settings", ["no-auto-update", "signed-in"]);
		await page.getByRole("button", { name: /^Account menu for /u }).click();
		await page
			.getByRole("menuitem", { exact: true, name: "Customise sidebar" })
			.click();
		const under = (name: string) =>
			customiseOf(page)
				.getByRole("list", { exact: true, name })
				.locator("[data-row]")
				.evaluateAll((all) => all.map((row) => row.getAttribute("data-row")));
		const grip = (id: string) => page.locator(`[data-row="${id}"] [data-grip]`);
		const top = (id: string) =>
			page.locator(`[data-row="${id}"]`).evaluate((row) => {
				const box = row.getBoundingClientRect();
				return box.top + box.height / 2;
			});
		// Right: a main item goes under the one above it, which opens.
		await grip("custom").focus();
		await page.keyboard.press("ArrowRight");
		await expect.poll(() => under("HUDs")).toEqual(["custom"]);
		await grip("studio").focus();
		await page.keyboard.press("ArrowRight");
		await expect.poll(() => under("HUDs")).toEqual(["custom", "studio"]);

		// Left: the last subitem becomes a main item right behind HUDs.
		const landing = page.locator('[data-part="landing"]');
		await dragTo(page, grip("studio"), await top("studio"), -40);
		await expect(landing).toHaveAttribute("data-level", "0");
		await page.mouse.up();
		expect(await under("HUDs")).toEqual(["custom"]);

		// Right: back under it.
		await dragTo(page, grip("studio"), await top("studio"), 40);
		await expect(landing).toHaveAttribute("data-level", "1");
		await page.mouse.up();
		expect(await under("HUDs")).toEqual(["custom", "studio"]);

		// The same two moves with the arrow keys.
		await grip("custom").focus();
		await page.keyboard.press("ArrowLeft");
		expect(await under("HUDs")).toEqual(["studio"]);
		await expect(grip("custom")).toBeFocused();
		await page.keyboard.press("ArrowRight");
		expect(await under("HUDs")).toEqual(["studio", "custom"]);

		// And with the row's menu, to any main item.
		await page.locator('[data-row="custom"]').hover();
		await page.getByRole("button", { name: "Move Installations to…" }).click();
		await page
			.getByRole("menuitem", { exact: true, name: "Downloads" })
			.click();
		await expect.poll(() => under("Downloads")).toEqual(["custom"]);
		await page.getByRole("button", { name: "Hide Studio" }).click();

		// A main item takes its subitems along.
		await grip("downloads").focus();
		await page.keyboard.press("ArrowRight");
		expect(await under("Feed")).toEqual(["downloads", "custom"]);
		expect(await seriousViolations(page)).toEqual([]);

		await page.getByRole("button", { name: "Done" }).click();
		await page.waitForLoadState("networkidle");
		await page.reload();
		const nav = navOf(page);
		await nav.getByRole("button", { name: "Feed pages" }).click();
		for (const name of ["Downloads", "Installations"]) {
			await expect(
				nav.getByRole("button", { exact: true, name })
			).toBeVisible();
		}
		// Its last page is hidden and the other one is away: no arrow left.
		await expect(nav.getByRole("button", { name: "HUDs pages" })).toHaveCount(
			0
		);
		expect(problems).toEqual([]);
	});

	test("by keyboard: arrows on the grip, the eye, Esc", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		await page.getByRole("button", { name: "Customise sidebar" }).click();
		await expect(
			page.getByRole("button", { exact: true, name: "Move Home" })
		).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await expect(customiseOf(page).getByRole("status")).toHaveText(
			"Home, 2 of 7"
		);
		await expect(
			page.getByRole("button", { exact: true, name: "Move Home" })
		).toBeFocused();
		await page.getByRole("button", { name: "Hide Feed" }).click();
		await expect(page.getByRole("button", { name: "Show Feed" })).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(customiseOf(page)).toHaveCount(0);
		expect(await navLabels(page)).toEqual([
			"Chat",
			"Home",
			"Downloads",
			"HUDs",
			"Installations",
			"Studio",
		]);
	});

	test("a click on the dimmed page is Done", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		await page.getByRole("button", { name: "Customise sidebar" }).click();
		await page.mouse.click(700, 400);
		await expect(customiseOf(page)).toHaveCount(0);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Settings"
		);
	});

	test("the account's saved layout comes with sign-in", async ({ page }) => {
		await open(page, "downloads", [
			"no-auto-update",
			"signed-in",
			"nav-layout-saved",
		]);
		// That layout was saved with the old Servers row (#1266): Servers is
		// in the PLAY button's menu now. Home, which that layout doesn't list,
		// comes first, then the saved order.
		await expect
			.poll(async () => (await navLabels(page)).slice(0, 2))
			.toEqual(["Home", "Downloads"]);
		await expect(
			navOf(page).getByRole("button", { exact: true, name: "Servers" })
		).toHaveCount(0);
		await expect(
			navOf(page).getByRole("button", { exact: true, name: "Chat" })
		).toHaveCount(0);
	});

	test("the next player doesn't get the layout of the one before", async ({
		page,
	}) => {
		const feed = navOf(page).getByRole("button", { exact: true, name: "Feed" });
		const kept = () =>
			page.evaluate(() => localStorage.getItem("nav-layout:launcher"));
		await open(page, "downloads", ["no-auto-update", "signed-in"]);
		await feed.click({ button: "right" });
		await rowsOf(page).filter({ hasText: "Hide" }).click();
		await expect(feed).toHaveCount(0);
		await expect.poll(kept).toContain('"owner":"u1"');

		// The mock knows one player, so the layout is made somebody else's here.
		const theirs = (await kept())?.replace('"owner":"u1"', '"owner":"u2"');
		await page.addInitScript((value) => {
			localStorage.setItem("nav-layout:launcher", value);
		}, theirs ?? "");
		// An account with no layout of its own: the default menu.
		await page.reload();
		await expect(feed).toBeVisible();
		expect(await kept()).toBeNull();

		// An account with an older one: that one, not the newer copy on this PC.
		await open(page, "downloads", [
			"no-auto-update",
			"signed-in",
			"nav-layout-saved",
		]);
		await expect
			.poll(async () => (await navLabels(page)).slice(0, 2))
			.toEqual(["Home", "Downloads"]);
		await expect(feed).toBeVisible();
		await expect(
			navOf(page).getByRole("button", { exact: true, name: "Chat" })
		).toHaveCount(0);
		await expect.poll(kept).toContain('"owner":"u1"');
	});

	test("without the account route the layout stays on this PC, with no error", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "downloads", [
			"no-auto-update",
			"signed-in",
			"nav-layout-404",
		]);
		await navOf(page)
			.getByRole("button", { name: "Installations" })
			.click({ button: "right" });
		await rowsOf(page).filter({ hasText: "Move up" }).click();
		expect((await navLabels(page)).slice(-3)).toEqual([
			"Installations",
			"HUDs",
			"Studio",
		]);
		await page.waitForTimeout(800);
		expect(problems).toEqual([]);
	});
});
