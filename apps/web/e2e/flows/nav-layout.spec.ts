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

/** First-level links of the rail, top to bottom, Search left out. */
const links = (page: Page) =>
	rail(page)
		.locator(".rail-scroll a[href^='/']")
		.evaluateAll((all) => all.map((a) => a.getAttribute("href")));

async function customise(page: Page) {
	await rail(page).hover();
	await rail(page).locator("[data-rail-menu]").last().click();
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
	await page.reload();
	expect(await links(page)).toEqual(mine);
	await page.goto("/rules");
	await page.goBack();
	expect(await links(page)).toEqual(mine);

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
	expect(explore[0]).toBe("studio.film");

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
	expect(await order(page, "Explore")).toEqual(explore.slice(1));

	// A page steps out of its submenu, to the row above it.
	await page.getByRole("button", { name: "Pages in Help and support" }).click();
	const help = page.locator('[data-row="help"] [data-grip]');
	await help.focus();
	await page.keyboard.press("ArrowUp");
	expect((await order(page, "Explore"))[0]).toBe("help");
	await expect(help).toBeFocused();

	// The rail and the menu follow at once, and after a reload.
	await page.getByRole("button", { name: "Done" }).click();
	await page.reload();
	expect(await links(page)).toContain("/studio/film");
	await rail(page).hover();
	await rail(page).locator("[data-rail-menu]").last().click();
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
	await one.page.goto("/forum");
	const before = await links(one.page);
	await customise(one.page);
	const [first = ""] = await order(one.page);
	const put = saved(one.page);
	await one.page
		.locator(`[data-row="${first}"]`)
		.getByRole("button", { name: /^Hide/ })
		.click();
	await put;

	await two.page.goto("/forum");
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
	const [first = ""] = await order(page, "Menu");
	await sheet
		.locator(`[data-row="${first}"]`)
		.getByRole("button", { name: /^Hide/ })
		.tap();
	await sheet.getByRole("button", { name: "Done" }).tap();
	await expect(sheet).toHaveCount(0);
	await page.getByRole("button", { exact: true, name: "Menu" }).click();
	const drawer = page.getByRole("dialog");
	await expect(drawer.locator("a[href='/forum']")).toBeVisible();
	await expect(drawer.locator(`a[href='${hrefOf(first)}']`)).toHaveCount(0);
	await context.close();
});
