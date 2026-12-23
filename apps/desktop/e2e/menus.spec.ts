// The launcher's right-click menus and the sidebar's Customise mode (issues
// #568 and #569) against the browser mock.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const menuOf = (page: Page) => page.getByRole("menu");
const rowsOf = (page: Page) => menuOf(page).getByRole("menuitem");
const labelsOf = (page: Page) =>
	menuOf(page).locator(".ctx-menu__label").allTextContents();
const navOf = (page: Page) => page.getByRole("navigation", { name: "Pages" });
/** The rows by name; the arrow at a row's end (#1545) is not a row. */
const navLabels = (page: Page) =>
	navOf(page).locator("button:not(.rail-chevron)").allInnerTexts();
const customiseOf = (page: Page) =>
	page.getByRole("region", { name: "Customise sidebar" });
/** The rows of one menu in Customise mode, top to bottom. */
const customiseOrder = (page: Page, menu = "Sidebar") =>
	customiseOf(page)
		.getByRole("region", { exact: true, name: menu })
		.locator("[data-row]")
		.evaluateAll((rows) => rows.map((r) => r.getAttribute("data-row")));

// Community, Chat and Market are main rows (#742), as on titan.tf.
const DEFAULT = [
	"home",
	"community",
	"chat",
	"market",
	"supply",
	"feed",
	"downloads",
	"huds",
	"custom",
];

async function dragTo(page: Page, grip: Locator, y: number) {
	// A small window shows part of the list: a player scrolls to the row first.
	await grip.scrollIntoViewIfNeeded();
	const box = await grip.boundingBox();
	if (!box) {
		throw new Error("no grip");
	}
	const x = box.x + box.width / 2;
	await page.mouse.move(x, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(x, y, { steps: 6 });
}

test.describe("right-click menus", () => {
	test("the webview's own menu never opens, on any page", async ({ page }) => {
		const problems = watch(page);
		await open(page, "downloads", ["no-auto-update", "signed-in"]);
		await page.evaluate(() => {
			const seen: boolean[] = [];
			Object.assign(window, { seen });
			// Read once every other listener has had the event.
			window.addEventListener(
				"contextmenu",
				(e) => setTimeout(() => seen.push(e.defaultPrevented)),
				true
			);
		});
		for (const target of [
			page.getByRole("heading", { level: 1 }),
			page.locator(".ln-pack").first(),
			navOf(page).getByRole("button").first(),
		]) {
			await target.click({ button: "right" });
			await expect(menuOf(page)).toBeVisible();
			await page.keyboard.press("Escape");
			await expect(menuOf(page)).toHaveCount(0);
		}
		await expect
			.poll(() =>
				page.evaluate(() => (window as unknown as { seen: boolean[] }).seen)
			)
			.toEqual([true, true, true]);
		expect(problems).toEqual([]);
	});

	test("a pack: Verify files, Repair, Open folder and Uninstall, which asks first", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		const pack = page
			.locator(".ln-pack")
			.filter({ has: page.getByRole("button", { name: /: more$/u }) })
			.first();
		await pack.click({ button: "right", position: { x: 120, y: 12 } });
		await expect(menuOf(page)).toBeVisible();
		const labels = await labelsOf(page);
		expect(labels.slice(-4)).toEqual([
			"Verify files",
			"Repair",
			"Open folder",
			"Uninstall",
		]);
		await rowsOf(page).filter({ hasText: "Uninstall" }).click();
		await expect(page.getByRole("alertdialog")).toBeVisible();
		await page.getByRole("button", { name: "Keep" }).click();
		await expect(page.getByRole("alertdialog")).toHaveCount(0);
		// Still installed: its card keeps the "more" button.
		const more = pack.getByRole("button", { name: /: more$/u });
		await expect(more).toBeVisible();
		const name = (await more.getAttribute("aria-label"))?.split(":")[0];

		await pack.click({ button: "right", position: { x: 120, y: 12 } });
		await rowsOf(page).filter({ hasText: "Uninstall" }).click();
		await page
			.getByRole("alertdialog")
			.getByRole("button", { name: "Uninstall" })
			.click();
		await expect(page.getByRole("alertdialog")).toHaveCount(0);
		await expect(
			page.getByRole("button", { exact: true, name: `${name}: install` })
		).toBeVisible();
	});

	test("a menu stays when the page moves by itself and closes when the player scrolls", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		await page.locator(".ln-pack").first().click({ button: "right" });
		await expect(menuOf(page)).toBeVisible();
		const moved = await page.evaluate(async () => {
			const box = [...document.querySelectorAll("*")].find(
				(el) =>
					el.scrollHeight > el.clientHeight + 40 &&
					["auto", "scroll"].includes(getComputedStyle(el).overflowY)
			);
			box?.scrollBy({ behavior: "instant", top: 40 });
			await new Promise((r) => setTimeout(r, 200));
			return box?.scrollTop ?? 0;
		});
		expect(moved).toBeGreaterThan(0);
		await expect(menuOf(page)).toBeVisible();
		await page.mouse.move(700, 500);
		await page.mouse.wheel(0, 60);
		await expect(menuOf(page)).toHaveCount(0);
	});

	test("a chat message: staff get Delete, players don't", async ({ page }) => {
		for (const staff of [false, true]) {
			await open(page, "chat", staff ? ["signed-in", "staff"] : ["signed-in"]);
			await page.reload();
			await page
				.getByRole("button", { name: /Global/u })
				.first()
				.click();
			const line = page
				.getByRole("log", { name: "Global messages" })
				.getByText("upgrade crit resist before the tank");
			await line.click({ button: "right" });
			await expect(menuOf(page)).toBeVisible();
			expect(await labelsOf(page)).toEqual(
				staff
					? ["Copy text", "View profile", "Delete message"]
					: ["Copy text", "View profile"]
			);
			if (staff) {
				await rowsOf(page).filter({ hasText: "Delete message" }).click();
				await expect(line).toHaveCount(0);
			}
		}
	});

	test("a text field: Cut, Copy, Paste and Select all", async ({ page }) => {
		await open(page, "downloads", ["no-auto-update"]);
		const search = page.getByRole("searchbox").or(page.getByRole("textbox"));
		const field = search.first();
		await field.fill("mvm");
		await field.selectText();
		await field.click({ button: "right" });
		await expect(menuOf(page)).toBeVisible();
		const labels = await labelsOf(page);
		expect(labels.slice(0, 4)).toEqual(["Cut", "Copy", "Paste", "Select all"]);
		await rowsOf(page).filter({ hasText: "Cut" }).click();
		await expect(field).toHaveValue("");
		// A letter typed in a field is text, never a row's shortcut.
		await field.pressSequentially("f");
		await expect(field).toHaveValue("f");
	});

	test("the sidebar: Back and Forward follow the pages, by menu and by key", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		const title = page.getByRole("heading", { level: 1 });
		// Signed out, Settings is the gear beside Sign in (#1137).
		await page.getByRole("button", { exact: true, name: "Settings" }).click();
		await expect(title).toHaveText("Settings");
		await title.click({ button: "right" });
		const back = rowsOf(page).filter({ hasText: "Back" });
		const forward = rowsOf(page).filter({ hasText: "Forward" });
		await expect(forward).toHaveAttribute("aria-disabled", "true");
		await back.click();
		await expect(title).toHaveText("Downloads");
		await page.keyboard.press("Alt+ArrowRight");
		await expect(title).toHaveText("Settings");
		await page.keyboard.press("Alt+ArrowLeft");
		await expect(title).toHaveText("Downloads");
	});

	test("opens from the keyboard, moves with the arrows, gives focus back", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		const item = navOf(page).getByRole("button", { name: "Installations" });
		await item.focus();
		await page.keyboard.press("Shift+F10");
		await expect(menuOf(page)).toBeVisible();
		await page.keyboard.press("End");
		await expect(
			menuOf(page).locator(".ctx-menu__item[data-active]")
		).toHaveText("Customise sidebar");
		await page.keyboard.press("Escape");
		await expect(menuOf(page)).toHaveCount(0);
		await expect(item).toBeFocused();
	});

	test("stays inside the window near its corner", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		await page.mouse.click(895, 595, { button: "right" });
		await expect(menuOf(page)).toBeVisible();
		const box = await menuOf(page).boundingBox();
		expect(box && box.x + box.width).toBeLessThanOrEqual(900);
		expect(box && box.y + box.height).toBeLessThanOrEqual(600);
	});
});

test.describe("customise the sidebar", () => {
	test("Hide and Move from an item's menu are saved", async ({ page }) => {
		await open(page, "downloads", ["no-auto-update"]);
		const item = (name: string) =>
			navOf(page).getByRole("button", { exact: true, name });
		await item("Feed").click({ button: "right" });
		await rowsOf(page).filter({ hasText: "Hide" }).click();
		await expect(item("Feed")).toHaveCount(0);
		await item("Installations").focus();
		for (let step = 0; step < 8; step += 1) {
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
		// Tall enough that the list doesn't scroll under the pointer.
		await page.setViewportSize({ height: 1000, width: 900 });
		await open(page, "downloads", ["no-auto-update", "signed-in"]);
		const account = page.getByRole("button", { name: /^Account menu for /u });
		const row = (name: string) =>
			page.getByRole("menuitem", { exact: true, name });
		await account.click();
		await row("Customise sidebar").click();
		const menu = await customiseOrder(page, "Account menu");
		expect(menu).toEqual([
			"menu.account",
			"menu.profile",
			"menu.studio",
			"menu.settings",
		]);
		await expect(
			page.getByRole("button", { name: "Hide Settings" })
		).toHaveCount(0);

		// Dragged by its name to the top of the sidebar.
		const first = await page.locator('[data-row="home"]').boundingBox();
		if (!first) {
			throw new Error("no first row");
		}
		const settings = page.locator('[data-row="menu.settings"]');
		await dragTo(page, settings, first.y + 2);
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
		await expect(row("Studio")).toBeVisible();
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

	test("by keyboard: arrows on the grip, the eye, Esc", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		await page.getByRole("button", { name: "Customise sidebar" }).click();
		await expect(page.getByRole("button", { name: "Move Home" })).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await expect(customiseOf(page).getByRole("status")).toHaveText(
			"Home, 2 of 9"
		);
		await expect(page.getByRole("button", { name: "Move Home" })).toBeFocused();
		await page.getByRole("button", { name: "Hide Feed" }).click();
		await expect(page.getByRole("button", { name: "Show Feed" })).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(customiseOf(page)).toHaveCount(0);
		expect(await navLabels(page)).toEqual([
			"Community",
			"Home",
			"Chat",
			"Market",
			"Supply Store",
			"Downloads",
			"HUDs",
			"Installations",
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
		// in the PLAY button's menu now, so the list starts at Downloads.
		await expect.poll(async () => (await navLabels(page))[0]).toBe("Downloads");
		await expect(
			navOf(page).getByRole("button", { exact: true, name: "Servers" })
		).toHaveCount(0);
		await expect(
			navOf(page).getByRole("button", { exact: true, name: "Chat" })
		).toHaveCount(0);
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
		expect((await navLabels(page))[7]).toBe("Installations");
		await page.waitForTimeout(800);
		expect(problems).toEqual([]);
	});
});
