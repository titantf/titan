// Drawers on a phone (#4582): each keeps off the edges of the screen, and a tap
// outside closes it and presses nothing behind it.
import {
	type BrowserContext,
	expect,
	type Locator,
	type Page,
	test,
} from "@playwright/test";

import { ROLE_USERS } from "../env";
import { forceTheme } from "../fixtures";
import { clearRewards, openSession } from "./helpers";
import { giveWeapons, MINIGUN, MODELS } from "./kept-weapons";

const PHONE = { height: 844, width: 390 };
/** `--sheet-gap`, 0.5rem. */
const GAP = 8;
/** Of a dialog, menu or sheet (drawer-grip.tsx), and of bottom-sheet.tsx. */
const HANDLE = ".drawer-grip, [data-sheet-drag]";
/** Longer than the long press that opens an item's window (item-hover.tsx). */
const LONG_PRESS_MS = 700;

test.beforeAll(() => {
	giveWeapons(ROLE_USERS.user);
});

/** Waits until the drawer has slid in. */
async function atRest(drawer: Locator) {
	let last = -1;
	await expect
		.poll(
			async () => {
				const before = last;
				last = (await drawer.boundingBox())?.y ?? -1;
				return last >= 0 && last === before;
			},
			{ intervals: [150], timeout: 10_000 }
		)
		.toBe(true);
}

/** The space around the drawer, its corners, and its share of the height. */
const placeOf = (drawer: Locator) =>
	drawer.evaluate((el) => {
		const box = el.getBoundingClientRect();
		// The room a fixed box gets: the test browser keeps a strip of the window
		// for its scrollbar, a phone does not.
		const probe = document.createElement("div");
		probe.style.cssText = "position:fixed;inset:0;visibility:hidden";
		document.body.append(probe);
		const room = probe.getBoundingClientRect();
		probe.remove();
		return {
			bottom: Math.round(window.innerHeight - box.bottom),
			corner: getComputedStyle(el).borderBottomLeftRadius,
			half: box.height <= window.innerHeight / 2 + 1,
			left: Math.round(box.left),
			right: Math.round(room.right - box.right),
		};
	});

async function expectDrawer(drawer: Locator) {
	await atRest(drawer);
	const { corner, ...place } = await placeOf(drawer);
	expect(place).toEqual({ bottom: GAP, half: true, left: GAP, right: GAP });
	expect(Number.parseFloat(corner)).toBeGreaterThan(0);
	await expect(drawer.locator(HANDLE).first()).toBeVisible();
}

/** The close button is in the drawer's top right corner. */
async function expectCloseInCorner(drawer: Locator) {
	const close = drawer.getByRole("button", { exact: true, name: "Close" });
	const [button, box] = [await close.boundingBox(), await drawer.boundingBox()];
	if (!(button && box)) {
		throw new Error("the drawer has no close button to see");
	}
	expect(box.x + box.width - (button.x + button.width)).toBeLessThan(24);
	expect(button.y - box.y).toBeLessThan(40);
}

const tileOf = (page: Page) =>
	page
		.locator("main button", {
			has: page.getByRole("img", { name: MINIGUN }),
		})
		.first();

/** Holds a finger on the item until its window opens. */
async function holdItem(context: BrowserContext, page: Page) {
	const tile = tileOf(page);
	await tile.scrollIntoViewIfNeeded();
	const box = await tile.boundingBox();
	if (!box) {
		throw new Error("the tile has no place on the page");
	}
	const finger = await context.newCDPSession(page);
	await finger.send("Input.dispatchTouchEvent", {
		touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 3 }],
		type: "touchStart",
	});
	await page.waitForTimeout(LONG_PRESS_MS);
	await finger.send("Input.dispatchTouchEvent", {
		touchPoints: [],
		type: "touchEnd",
	});
	await finger.detach();
}

/** A spot above the drawer with a link or a button of the page under it. */
const pressableAbove = (drawer: Locator) =>
	drawer.evaluate((el) => {
		const { top } = el.getBoundingClientRect();
		const spots = [...document.querySelectorAll("main a, main button")]
			.map((part) => part.getBoundingClientRect())
			.filter((box) => box.width > 0 && box.height > 0)
			.map((box) => ({
				x: box.x + box.width / 2,
				y: box.y + box.height / 2,
			}))
			.filter((spot) => spot.y > 80 && spot.y < top - 20);
		return spots.at(0) ?? { x: window.innerWidth / 2, y: top / 2 };
	});

test("the item window: off the edges, and a tap outside only closes it (#4582)", async ({
	browser,
}, info) => {
	test.setTimeout(120_000);
	const { api, context, page } = await openSession(browser, "user", {
		touch: true,
	});
	await page.setViewportSize(PHONE);
	await page.route(MODELS, (route) => route.fulfill({ status: 404 }));
	await clearRewards(api);
	const card = page.locator("#item-preview-card");

	for (const theme of ["light", "dark"] as const) {
		await forceTheme(page, theme);
		await page.goto("/inventory/me?q=Giant+Heavy");
		await expect(tileOf(page)).toBeVisible();
		await holdItem(context, page);
		await expect(card).toBeVisible();
		await expectDrawer(card);
		await expectCloseInCorner(card);
		await page.screenshot({ path: info.outputPath(`item-${theme}.png`) });
		const url = page.url();
		const spot = await pressableAbove(card);
		await page.touchscreen.tap(spot.x, spot.y);
		await expect(card).toBeHidden();
		// The page behind took nothing of that tap.
		await page.waitForTimeout(500);
		expect(page.url()).toBe(url);
		await expect(page.getByRole("dialog")).toHaveCount(0);
	}

	await holdItem(context, page);
	await expect(card).toBeVisible();
	await atRest(card);
	await card.getByRole("button", { exact: true, name: "Close" }).tap();
	await expect(card).toBeHidden();
	await context.close();
});

test("a drawer over a drawer: each tap outside closes the top one (#4582)", async ({
	browser,
}, info) => {
	const { api, context, page } = await openSession(browser, "user", {
		touch: true,
	});
	await page.setViewportSize(PHONE);
	await clearRewards(api);
	await page.goto("/notifications");
	await page.getByRole("button", { name: /^Filters/ }).tap();
	const filters = page.getByRole("dialog", { name: "Filters" });
	await expect(filters).toBeVisible();
	await expectDrawer(filters);
	await expectCloseInCorner(filters);
	await filters.getByRole("combobox", { name: "Year" }).tap();
	const years = page.getByRole("dialog", { name: "Year" });
	await expect(years).toBeVisible();
	await expectDrawer(years);
	await page.screenshot({ path: info.outputPath("nested.png") });
	const { pathname } = new URL(page.url());

	await page.touchscreen.tap(PHONE.width / 2, 120);
	await expect(years).toBeHidden();
	await expect(filters).toBeVisible();
	await atRest(filters);
	await page.touchscreen.tap(PHONE.width / 2, 120);
	await expect(filters).toBeHidden();
	expect(new URL(page.url()).pathname).toBe(pathname);
	await context.close();
});
