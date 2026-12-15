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
const navLabels = (page: Page) =>
	navOf(page).getByRole("button").allInnerTexts();
const customiseOf = (page: Page) =>
	page.getByRole("region", { name: "Customise sidebar" });
const customiseOrder = (page: Page) =>
	customiseOf(page)
		.locator("[data-nav-row]")
		.evaluateAll((rows) => rows.map((r) => r.getAttribute("data-nav-row")));

const DEFAULT = [
	"downloads",
	"custom",
	"servers",
	"chat",
	"account",
	"settings",
];

async function dragTo(page: Page, grip: Locator, y: number) {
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
		await open(page, "servers", ["no-auto-update", "signed-in"]);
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
			page.getByRole("row").nth(1),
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

	test("a server: Connect, Copy address and favourites, by click and by key", async ({
		page,
		context,
	}) => {
		await context.grantPermissions(["clipboard-read", "clipboard-write"]);
		await open(page, "servers", ["no-auto-update"]);
		const row = page
			.getByRole("row")
			.filter({ has: page.getByRole("button", { name: "Add to favourites" }) })
			.filter({ has: page.getByRole("button", { name: /^Connect/u }) })
			.first();
		const name = await row.getByRole("cell").nth(1).innerText();
		await row.click({ button: "right" });
		await expect(menuOf(page)).toBeVisible();
		expect(await labelsOf(page)).toEqual([
			"Connect",
			"Copy address",
			"Add to favourites",
		]);
		expect(await seriousViolations(page, ".ctx-menu")).toEqual([]);

		await page.keyboard.press("Control+c");
		await expect(menuOf(page)).toHaveCount(0);
		await expect(page.getByText("Address copied")).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
			/:\d+$/u
		);

		// F on the focused row does what the menu's row does. Favourites sort
		// first, so find the row again by its name.
		await row.getByRole("button", { name: "Add to favourites" }).focus();
		await page.keyboard.press("f");
		const [firstLine] = name.split("\n");
		const same = page.getByRole("row").filter({ hasText: firstLine });
		await expect(
			same.getByRole("button", { name: "Remove from favourites" })
		).toHaveCount(1);
	});

	test("a pack: Verify files, Open folder and Uninstall, which asks first", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		const pack = page
			.locator(".ln-pack")
			.filter({ has: page.getByRole("button", { name: /^Uninstall/u }) })
			.first();
		await pack.click({ button: "right", position: { x: 120, y: 12 } });
		await expect(menuOf(page)).toBeVisible();
		const labels = await labelsOf(page);
		expect(labels.slice(-3)).toEqual([
			"Verify files",
			"Open folder",
			"Uninstall",
		]);
		await rowsOf(page).filter({ hasText: "Uninstall" }).click();
		await expect(page.getByRole("alertdialog")).toBeVisible();
		await page.getByRole("button", { name: "Keep" }).click();
		await expect(page.getByRole("alertdialog")).toHaveCount(0);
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
		await open(page, "servers", ["no-auto-update"]);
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
		await navOf(page).getByRole("button", { name: "Servers" }).click();
		await expect(title).toHaveText("Servers");
		await title.click({ button: "right" });
		const back = rowsOf(page).filter({ hasText: "Back" });
		const forward = rowsOf(page).filter({ hasText: "Forward" });
		await expect(forward).toHaveAttribute("aria-disabled", "true");
		await back.click();
		await expect(title).toHaveText("Downloads");
		await page.keyboard.press("Alt+ArrowRight");
		await expect(title).toHaveText("Servers");
		await page.keyboard.press("Alt+ArrowLeft");
		await expect(title).toHaveText("Downloads");
	});

	test("opens from the keyboard, moves with the arrows, gives focus back", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		const item = navOf(page).getByRole("button", { name: "Servers" });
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
		await open(page, "servers", ["no-auto-update"]);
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
		await item("Chat").click({ button: "right" });
		await rowsOf(page).filter({ hasText: "Hide" }).click();
		await expect(item("Chat")).toHaveCount(0);
		await item("Servers").focus();
		await page.keyboard.press("Alt+ArrowUp");
		await page.keyboard.press("Alt+ArrowUp");
		await expect(item("Servers")).toBeFocused();
		expect((await navLabels(page))[0]).toBe("Servers");
		await page.waitForLoadState("networkidle");
		await page.reload();
		await expect(navOf(page)).toBeVisible();
		expect((await navLabels(page))[0]).toBe("Servers");
		await expect(item("Chat")).toHaveCount(0);
		// The open page and Settings can't be hidden.
		await item("Settings").click({ button: "right" });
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

		const list = await customiseOf(page).locator("ul").boundingBox();
		if (!list) {
			throw new Error("no list");
		}
		const grip = (id: string) => page.locator(`[data-nav-grip="${id}"]`);
		await dragTo(page, grip("chat"), list.y + 2);
		await expect(page.locator('[data-part="landing"]')).toBeVisible();
		await page.mouse.up();
		await expect(page.locator('[data-part="landing"]')).toHaveCount(0);
		expect((await customiseOrder(page))[0]).toBe("chat");

		await dragTo(page, grip("chat"), list.y + list.height + 20);
		await page.mouse.up();
		expect((await customiseOrder(page)).at(-1)).toBe("chat");

		await page.getByRole("button", { name: "Reset" }).click();
		expect(await customiseOrder(page)).toEqual(DEFAULT);
		await expect(page.getByRole("button", { name: "Reset" })).toBeDisabled();
		await page.getByRole("button", { name: "Done" }).click();
		await expect(customiseOf(page)).toHaveCount(0);
		expect(problems).toEqual([]);
	});

	test("by keyboard: arrows on the grip, the eye, Esc", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		await page.getByRole("button", { name: "Customise sidebar" }).click();
		await expect(
			page.getByRole("button", { name: "Move Downloads" })
		).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await expect(customiseOf(page).getByRole("status")).toHaveText(
			"Downloads, 2 of 6"
		);
		await expect(
			page.getByRole("button", { name: "Move Downloads" })
		).toBeFocused();
		await page.getByRole("button", { name: "Hide Chat" }).click();
		await expect(page.getByRole("button", { name: "Show Chat" })).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Hide Settings" })
		).toHaveCount(0);
		await page.keyboard.press("Escape");
		await expect(customiseOf(page)).toHaveCount(0);
		expect(await navLabels(page)).toEqual([
			"Custom folder",
			"Downloads",
			"Servers",
			"Account",
			"Settings",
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
		await expect.poll(async () => (await navLabels(page))[0]).toBe("Servers");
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
			.getByRole("button", { name: "Servers" })
			.click({ button: "right" });
		await rowsOf(page).filter({ hasText: "Move up" }).click();
		expect((await navLabels(page))[1]).toBe("Servers");
		await page.waitForTimeout(800);
		expect(problems).toEqual([]);
	});
});
