// The player's own menus (Customise mode): reorder by dragging and by
// keyboard, move between the sidebar and the account menu, hide, reset, the
// phone's sheet, and the same layout on every device signed in to the account.
import { type Browser, expect, type Page, test } from "@playwright/test";

import { BASE_URL } from "../env";
import { monitorPage, routeDemoCdn } from "../fixtures";
import { openSession } from "./helpers";

test.describe.configure({ mode: "default" });

const PHONE = { height: 844, width: 390 };
const NAV_API = "/api/me/nav-layout/web";
const LEADERBOARDS = /\/leaderboards(?:\/|$)/u;

const rail = (page: Page) => page.locator(".rail");
const rows = (page: Page) => page.locator("[data-row]");
/** The items of one menu in Customise mode ("Menu" is the phone's sidebar). */
const menu = (page: Page, name: "Explore" | "Menu" | "Sidebar") =>
	page.getByRole("region", { exact: true, name }).locator("[data-row]");
const hrefOf = (id: string) => `/${id.replaceAll(".", "/")}`;

/** The sidebar's items in Customise mode, top to bottom. */
const order = (page: Page, name: "Explore" | "Menu" | "Sidebar" = "Sidebar") =>
	menu(page, name).evaluateAll((all) =>
		all.map((row) => (row as HTMLElement).dataset.row ?? "")
	);

/**
 * First-level links of the rail, top to bottom, Search left out. So are the
 * event rows above Home (Secret Santa, Advent): they come by date, a moment
 * after the page starts, and are not part of the player's layout.
 */
const links = (page: Page) =>
	rail(page)
		.locator(".rail-scroll a[href^='/']")
		.evaluateAll((all) =>
			all
				.filter((a) => !a.closest("[data-festive-nav]"))
				.map((a) => a.getAttribute("href"))
		);

/** The button of the account menu; the bell beside it opens a menu too. */
const accountButton = (page: Page) =>
	rail(page).locator("[data-rail-menu]:not([data-rail-bell])");

async function customise(page: Page) {
	await rail(page).hover();
	await accountButton(page).click();
	await page.getByRole("menuitem", { name: "Customise sidebar" }).click();
	await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
}

const saved = (page: Page) =>
	page.waitForResponse(
		(res) =>
			res.url().endsWith(NAV_API) &&
			res.request().method() === "PUT" &&
			res.status() === 200
	);

async function openSignedOut(browser: Browser, phone = false) {
	const context = await browser.newContext({
		baseURL: BASE_URL,
		...(phone ? { hasTouch: true, isMobile: true, viewport: PHONE } : {}),
	});
	const page = await context.newPage();
	await routeDemoCdn(page);
	return { context, monitor: monitorPage(page), page };
}

test("signed out: drag, hide and reset a row; a reload and Back keep it", async ({
	browser,
}) => {
	const { context, monitor, page } = await openSignedOut(browser);
	// Downloads: a row of the sidebar (the Community tab is not one).
	await page.goto("/downloads");
	const before = await links(page);
	await customise(page);
	const start = await order(page);
	const [first = "", second = "", third = ""] = start;

	// The open page moves but cannot be hidden.
	const here = page.locator('[data-row="downloads"]');
	await expect(here).toContainText("this page");
	await expect(here.getByRole("button", { name: /^Hide/ })).toHaveCount(0);

	// Drag the first row under the third.
	const grip = page.locator(`[data-row="${first}"] button`).first();
	const target = page.locator(`[data-row="${third}"]`);
	const from = await grip.boundingBox();
	const to = await target.boundingBox();
	if (!(from && to)) {
		throw new Error("rows are not on screen");
	}
	await page.mouse.move(from.x + 10, from.y + 10);
	await page.mouse.down();
	await page.mouse.move(to.x + 10, to.y + to.height - 2, { steps: 8 });
	await expect(page.locator('[data-part="landing"]')).toBeVisible();
	await page.mouse.up();
	expect(await order(page)).toEqual([second, third, first, ...start.slice(3)]);

	await page
		.locator(`[data-row="${third}"]`)
		.getByRole("button", { name: /^Hide/ })
		.click();
	await page.getByRole("button", { name: "Done" }).click();
	await expect(rows(page)).toHaveCount(0);
	const mine = await links(page);
	expect(mine).not.toContain(hrefOf(third));
	expect(mine.length).toBe(before.length - 1);

	// The server draws it this way: no swap after load.
	const html = await (await page.request.get("/downloads")).text();
	expect(html.indexOf(`href="${hrefOf(second)}"`)).toBeGreaterThan(0);
	// Asked again while the page changes under the question.
	const isMine = () =>
		expect(async () => expect(await links(page)).toEqual(mine)).toPass();
	await page.reload();
	await isMine();
	await page.goto("/rules");
	await page.goBack();
	await isMine();

	await customise(page);
	await page.getByRole("button", { name: "Reset to default" }).click();
	expect(await order(page)).toEqual(start);
	await page.keyboard.press("Escape");
	await expect.poll(() => links(page)).toEqual(before);
	expect(monitor.hydration).toEqual([]);
	await context.close();
});

test("keyboard: the arrow keys move a row and the change is read out", async ({
	browser,
}) => {
	const { context, page } = await openSignedOut(browser);
	await page.goto("/forum");
	await customise(page);
	const [first = "", second = ""] = await order(page);
	const grip = page.locator(`[data-row="${first}"] button`).first();
	await expect(grip).toBeFocused();
	await page.keyboard.press("ArrowDown");
	expect((await order(page)).slice(0, 2)).toEqual([second, first]);
	await expect(grip).toBeFocused();
	await expect(
		page.getByRole("status").filter({ hasText: ", 2 of " })
	).toHaveCount(1);
	await context.close();
});

test("an item moves from the account menu to the sidebar and back", async ({
	browser,
}) => {
	const { context, monitor, page } = await openSignedOut(browser);
	await page.goto("/forum");
	const before = await links(page);
	await customise(page);
	const sidebar = await order(page);
	const explore = await order(page, "Explore");
	expect(explore).toContain("studio.film");

	// Studio, dragged by its name to just above the sidebar's last row.
	const studio = page.locator('[data-row="studio.film"]');
	await studio.scrollIntoViewIfNeeded();
	const from = await studio.boundingBox();
	const last = await menu(page, "Sidebar").last().boundingBox();
	if (!(from && last)) {
		throw new Error("rows are not on screen");
	}
	await page.mouse.move(from.x + 90, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(last.x + 90, last.y + 4, { steps: 8 });
	await expect(page.locator('[data-part="landing"]')).toBeVisible();
	await page.mouse.up();
	expect(await order(page)).toEqual([
		...sidebar.slice(0, -1),
		"studio.film",
		...sidebar.slice(-1),
	]);
	const left = explore.filter((id) => id !== "studio.film");
	expect(await order(page, "Explore")).toEqual(left);

	// A page steps out of its submenu, to the row above it.
	await page.getByRole("button", { name: "Pages in Help and support" }).click();
	const help = page.locator('[data-row="help"] [data-grip]');
	await help.focus();
	await page.keyboard.press("ArrowUp");
	const stepped = await order(page, "Explore");
	expect(stepped.indexOf("help")).toBe(left.indexOf("menu.help"));
	expect(stepped.indexOf("menu.help")).toBe(left.indexOf("menu.help") + 1);
	await expect(help).toBeFocused();

	// The rail and the menu follow at once, and after a reload.
	await page.getByRole("button", { name: "Done" }).click();
	await page.reload();
	expect(await links(page)).toContain("/studio/film");
	await rail(page).hover();
	await accountButton(page).click();
	await expect(
		page.getByRole("menuitem", { name: "Help centre" })
	).toBeVisible();
	await expect(page.getByRole("menuitem", { name: "Studio" })).toHaveCount(0);

	await page.getByRole("menuitem", { name: "Customise sidebar" }).click();
	await page.locator('[data-row="studio.film"] [data-grip]').focus();
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("ArrowDown");
	expect(await order(page)).toEqual(sidebar);
	expect((await order(page, "Explore"))[0]).toBe("studio.film");
	await page.getByRole("button", { name: "Reset to default" }).click();
	await page.getByRole("button", { name: "Done" }).click();
	await expect.poll(() => links(page)).toEqual(before);
	expect(monitor.hydration).toEqual([]);
	await context.close();
});

test("subitems: out, under another item and hidden, by drag, key and menu (#849)", async ({
	browser,
}) => {
	const { context, monitor, page } = await openSignedOut(browser);
	await page.goto("/downloads");
	const before = await links(page);
	await customise(page);
	const row = (id: string) => page.locator(`[data-row="${id}"]`);
	const under = (name: string) =>
		page
			.getByRole("list", { exact: true, name })
			.locator("[data-row]")
			.evaluateAll((all) =>
				all.map((item) => (item as HTMLElement).dataset.row ?? "")
			);
	const pull = async (id: string, aside: number, level: string) => {
		await row(id).scrollIntoViewIfNeeded();
		const box = await row(id).locator("[data-grip]").boundingBox();
		if (!box) {
			throw new Error(`${id} is not on screen`);
		}
		const y = box.y + box.height / 2;
		await page.mouse.move(box.x + 10, y);
		await page.mouse.down();
		await page.mouse.move(box.x + 10 + aside, y, { steps: 6 });
		await expect(page.locator('[data-part="landing"]')).toHaveAttribute(
			"data-level",
			level
		);
		await page.mouse.up();
	};
	await page.getByRole("button", { name: "Pages in Shop" }).click();
	const shop = await under("Shop");
	expect(shop).toEqual(["items", "supply", "gifts"]);

	// Left makes it a main item right behind the Shop, right puts it back.
	await pull("gifts", -40, "0");
	expect(await under("Shop")).toEqual(["items", "supply"]);
	const main = await order(page);
	expect(main[main.indexOf("shop") + 3]).toBe("gifts");
	await pull("gifts", 40, "1");
	expect(await under("Shop")).toEqual(shop);

	// The same two moves with the arrow keys.
	const supply = row("supply").locator("[data-grip]");
	await supply.focus();
	await page.keyboard.press("ArrowLeft");
	expect(await under("Shop")).toEqual(["items", "gifts"]);
	await expect(supply).toBeFocused();
	await page.keyboard.press("ArrowRight");
	expect(await under("Shop")).toEqual(["items", "gifts", "supply"]);

	// And with the row's menu, to any main item.
	await row("supply").hover();
	await page.getByRole("button", { name: "Move Supply Store to…" }).click();
	await page.getByRole("menuitem", { exact: true, name: "Market" }).click();
	await expect.poll(async () => (await under("Market")).at(-1)).toBe("supply");
	await row("gifts").getByRole("button", { name: /^Hide/ }).click();
	await page.getByRole("button", { name: "Done" }).click();

	// The rail has it in its new place, after a reload too.
	await page.reload();
	expect(await links(page)).toEqual(before);
	await page.goto("/supply");
	const at = await links(page);
	expect(at.indexOf("/supply")).toBeGreaterThan(at.indexOf("/market"));
	expect(at.indexOf("/supply")).toBeLessThan(at.indexOf("/outpost"));
	expect(monitor.hydration).toEqual([]);
	await context.close();
});

test("the open section stays shut in a menu that opens on hover, and shows in one kept open (#6241)", async ({
	browser,
}) => {
	const { context, monitor, page } = await openSignedOut(browser);
	await page.mouse.move(900, 400);
	await page.goto("/stats");
	const tree = rail(page).locator(".rail-tree");
	const pages = tree.locator("a[href='/leaderboards']").first();
	// From Home down: the event rows above it come a moment after the start.
	const icons = rail(page).locator(".rail-scroll .rail-row:visible");
	const tops = () =>
		icons.evaluateAll((all) => {
			const own = all.filter((row) => !row.closest("[data-festive-nav]"));
			const first = own[0]?.getBoundingClientRect().top ?? 0;
			return own.map((row) =>
				Math.round(row.getBoundingClientRect().top - first)
			);
		});
	// Closed: no gap, so the icons stand one after the other.
	await expect(tree).toHaveCount(1);
	await expect(tree).toBeHidden();
	const closed = await tops();
	expect(closed.length).toBeGreaterThan(8);
	for (const [index, top] of closed.entries()) {
		expect(top - (closed[index - 1] ?? top)).toBeLessThan(80);
	}
	// Open under the pointer: nothing moves up or down, and the pages come
	// as the list beside the menu.
	const community = rail(page).locator("[data-active]").first();
	const flyout = page.locator("[data-flyout-root]");
	// Again when an event row came above it meanwhile and moved it away.
	await expect(async () => {
		await page.mouse.move(900, 400);
		await community.hover();
		await expect(flyout).toBeVisible({ timeout: 1500 });
	}).toPass({ timeout: 20_000 });
	await expect(flyout.locator("a[href='/leaderboards']").first()).toBeVisible();
	await expect(tree).toBeHidden();
	expect(await tops()).toEqual(closed);
	// The arrow still opens them under the row, and shuts them again.
	const arrow = community.locator("xpath=..").locator(".rail-chevron");
	await expect(arrow).toHaveAttribute("aria-expanded", "false");
	await arrow.click();
	await expect(arrow).toHaveAttribute("aria-expanded", "true");
	await expect(pages).toBeVisible();
	// They stay when the player picks one of them.
	await pages.click();
	await expect(page).toHaveURL(LEADERBOARDS);
	await expect(pages).toBeVisible();
	await arrow.click();
	await expect(tree).toHaveCount(0);
	// Kept open: the section opens by itself, from the first paint on.
	await context.addCookies([
		{ name: "titan-rail-open", url: BASE_URL, value: "1" },
	]);
	await page.mouse.move(900, 400);
	await page.reload();
	await expect(pages).toBeVisible();
	await expect(arrow).toHaveAttribute("aria-expanded", "true");
	expect(monitor.hydration).toEqual([]);
	await context.close();
});

test("signed in: the layout follows the account, a reset too", async ({
	browser,
}) => {
	const one = await openSession(browser, "user2");
	const two = await openSession(browser, "user2");
	for (const { page } of [one, two]) {
		// The seeded account has an unseen reward, shown over the page.
		await page.addLocatorHandler(
			page.getByRole("dialog").filter({ hasText: "You earned a reward" }),
			(dialog) =>
				dialog.getByRole("button", { exact: true, name: "OK" }).click()
		);
	}
	// Not the forum: its row comes first, and the open page cannot be hidden.
	await one.page.goto("/downloads");
	const before = await links(one.page);
	await customise(one.page);
	const [first = ""] = await order(one.page);
	const put = saved(one.page);
	await one.page
		.locator(`[data-row="${first}"]`)
		.getByRole("button", { name: /^Hide/ })
		.click();
	await put;

	await two.page.goto("/downloads");
	await expect.poll(() => links(two.page)).not.toContain(hrefOf(first));

	const reset = saved(one.page);
	await one.page.getByRole("button", { name: "Reset to default" }).click();
	await reset;
	await two.page.reload();
	await expect.poll(() => links(two.page)).toEqual(before);
	await one.context.close();
	await two.context.close();
});

test("phone: Customise menu opens a sheet from the drawer and Back keeps the page", async ({
	browser,
}) => {
	const { context, page } = await openSignedOut(browser, true);
	await page.goto("/forum");
	await page.getByRole("button", { exact: true, name: "Menu" }).click();
	await page.getByRole("button", { name: "Customise menu" }).click();
	const sheet = page.getByRole("dialog", { name: "Customise menu" });
	await expect(sheet).toBeVisible();
	// The first row is the open page, which cannot be hidden.
	const [open = "", next = ""] = await order(page, "Menu");
	expect(open).toBe("forum");
	await sheet
		.locator(`[data-row="${next}"]`)
		.getByRole("button", { name: /^Hide/ })
		.tap();

	// A subitem goes under another item by touch, with its row's menu.
	const shop = sheet.getByRole("list", { exact: true, name: "Shop" });
	await sheet.getByRole("button", { name: "Pages in Shop" }).tap();
	await expect(shop.locator('[data-row="supply"]')).toBeVisible();
	await sheet.getByRole("button", { name: "Move Supply Store to…" }).tap();
	await page
		.getByRole("dialog", { name: "Move Supply Store" })
		.getByRole("button", { exact: true, name: "Market" })
		.tap();
	await expect(shop.locator('[data-row="supply"]')).toHaveCount(0);
	await expect(
		sheet
			.getByRole("list", { exact: true, name: "Market" })
			.locator('[data-row="supply"]')
	).toHaveCount(1);
	await sheet.getByRole("button", { name: "Done" }).tap();
	await expect(sheet).toHaveCount(0);
	await page.getByRole("button", { exact: true, name: "Menu" }).click();
	const drawer = page.getByRole("dialog");
	await expect(drawer.locator("a[href='/forum']")).toBeVisible();
	await expect(drawer.locator(`a[href='${hrefOf(next)}']`)).toHaveCount(0);
	await context.close();
});
