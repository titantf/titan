// The item viewer (#2037): Inspect in an item's popover opens it large in 3D,
// by mouse, by keyboard and by touch. Back, Escape and Close leave the page as
// it was, and an item whose model fails keeps its picture.
import {
	type BrowserContext,
	expect,
	type Locator,
	type Page,
	test,
} from "@playwright/test";

import { ROLE_USERS } from "../env";
import { clearRewards, openSession } from "./helpers";
import { giveWeapons, liveModels, MINIGUN, MODELS } from "./kept-weapons";

const INVENTORY = "/inventory/me?q=Giant+Heavy";
/** The software renderer of the test machine is slow. */
const DRAWN = { timeout: 90_000 };
/** Longer than the long press that opens a popover (item-hover.tsx). */
const LONG_PRESS_MS = 700;
/** Its width in the test browser. */
const SCROLLBAR = 15;

test.beforeAll(() => {
	giveWeapons(ROLE_USERS.user);
});

const cardOf = (page: Page) => page.locator("#item-preview-card");
const inspectIn = (scope: Locator) =>
	scope.getByRole("button", { exact: true, name: "Inspect" });
const viewerOf = (page: Page) => page.locator("[data-item-inspect]");
const tileOf = (page: Page) =>
	page
		.locator("main button", {
			has: page.getByRole("img", { name: MINIGUN }),
		})
		.first();

/** The picture on a tile: what opens the popover. */
const pictureOf = (tile: Locator) => tile.locator("[data-item-hover]").first();

async function openInventory(
	browser: Parameters<typeof openSession>[0],
	{ models = true, touch = false } = {}
): Promise<{ context: BrowserContext; page: Page }> {
	const { api, context, page } = await openSession(browser, "user", { touch });
	await page.setViewportSize(
		touch ? { height: 844, width: 390 } : { height: 900, width: 1440 }
	);
	if (models) {
		await liveModels(page);
	} else {
		await page.route(MODELS, (route) => route.fulfill({ status: 404 }));
	}
	await clearRewards(api);
	await page.goto(INVENTORY);
	await expect(tileOf(page)).toBeVisible();
	return { context, page };
}

/**
 * An empty edge of the page. Not the left one: the side bar opens under the
 * mouse there and moves the page, so the tile slides away from the pointer.
 */
const ASIDE = [1430, 300] as const;

/** Points at the tile until its popover is there. */
async function hoverTile(page: Page, picture = pictureOf(tileOf(page))) {
	await expect(async () => {
		await page.mouse.move(...ASIDE);
		await picture.hover();
		await expect(cardOf(page)).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 30_000 });
}

/** The drawer slides in: a tap before it is in lands on the page behind it. */
async function atRest(card: Locator) {
	let last = -1;
	await expect
		.poll(
			async () => {
				const before = last;
				last = (await card.boundingBox())?.y ?? -1;
				return last >= 0 && last === before;
			},
			{ intervals: [150], timeout: 10_000 }
		)
		.toBe(true);
}

const scrollOf = (page: Page) => page.evaluate(() => window.scrollY);

/**
 * Presses Inspect as a hand does. Not `click()`: that one may scroll the page
 * first, and closing the viewer has to land on the same spot.
 */
async function pressInspect(page: Page) {
	const inspect = inspectIn(cardOf(page));
	await atRest(inspect);
	const box = await inspect.boundingBox();
	if (!box) {
		throw new Error("Inspect has no place on the page");
	}
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
		steps: 5,
	});
	await page.mouse.down();
	await page.mouse.up();
}

test("the mouse opens an item in 3D, zooms it, and Back closes it (#2037)", async ({
	browser,
}) => {
	test.setTimeout(180_000);
	const { context, page } = await openInventory(browser);
	await hoverTile(page);
	const { pathname, search } = new URL(page.url());
	const spot = await scrollOf(page);
	await pressInspect(page);
	const viewer = viewerOf(page);
	await expect(viewer).toBeVisible();
	await expect(cardOf(page)).toBeHidden();
	await expect(viewer.locator('[data-inspect="ready"]')).toBeVisible(DRAWN);
	const out = viewer.getByRole("button", { name: "Zoom out" });
	await viewer.getByRole("button", { name: "Zoom in" }).click();
	await expect(out).toBeEnabled();
	await viewer.getByRole("button", { name: "Reset view" }).click();
	await page.goBack();
	await expect(viewer).toBeHidden();
	expect(new URL(page.url()).pathname).toBe(pathname);
	expect(new URL(page.url()).search).toBe(search);
	expect(await scrollOf(page)).toBe(spot);
	await context.close();
});

test("the keyboard reaches Inspect, and Escape goes back to the item (#2037)", async ({
	browser,
}) => {
	test.setTimeout(180_000);
	const { context, page } = await openInventory(browser);
	const tile = tileOf(page);
	// Keyboard modality: reach the tile with Tab, as a keyboard user does.
	await tile.focus();
	await page.keyboard.press("Shift+Tab");
	await page.keyboard.press("Tab");
	await expect(tile).toBeFocused();
	await expect(cardOf(page)).toBeVisible();
	const inspect = inspectIn(cardOf(page));
	await expect(inspect).toBeVisible();
	await page.keyboard.press("Tab");
	await expect(inspect).toBeFocused();
	await expect(cardOf(page)).toBeVisible();
	await page.keyboard.press("Shift+Tab");
	await expect(tile).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(inspect).toBeFocused();
	await page.keyboard.press("Enter");
	const viewer = viewerOf(page);
	await expect(viewer).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(viewer).toBeHidden();
	await expect(tile).toBeFocused();
	await context.close();
});

test("a finger opens the viewer over the whole phone screen (#2037)", async ({
	browser,
}) => {
	test.setTimeout(180_000);
	const { context, page } = await openInventory(browser, { touch: true });
	const tile = tileOf(page);
	await tile.scrollIntoViewIfNeeded();
	const box = await tile.boundingBox();
	if (!box) {
		throw new Error("the tile has no place on the page");
	}
	const finger = await context.newCDPSession(page);
	const at = { x: box.x + box.width / 2, y: box.y + box.height / 3 };
	await finger.send("Input.dispatchTouchEvent", {
		touchPoints: [at],
		type: "touchStart",
	});
	await page.waitForTimeout(LONG_PRESS_MS);
	await finger.send("Input.dispatchTouchEvent", {
		touchPoints: [],
		type: "touchEnd",
	});
	await expect(cardOf(page)).toBeVisible();
	await atRest(cardOf(page));
	await inspectIn(cardOf(page)).tap();
	const viewer = viewerOf(page);
	await expect(viewer).toBeVisible();
	await expect(cardOf(page)).toBeHidden();
	await expect(async () => {
		const shown = await viewer.boundingBox();
		expect(shown?.x).toBe(0);
		// The test browser keeps a strip for its scrollbar; a phone has none.
		expect(shown?.width).toBeGreaterThanOrEqual(390 - SCROLLBAR);
		expect(shown?.height).toBe(844);
	}).toPass({ timeout: 10_000 });
	await expect(viewer.locator('[data-inspect="ready"]')).toBeVisible(DRAWN);
	// The line under the figure ends above the viewer's own hint.
	const line = await viewer.locator("figcaption").boundingBox();
	const hint = await viewer.locator("output").boundingBox();
	expect((line?.y ?? 0) + (line?.height ?? 0)).toBeLessThanOrEqual(
		hint?.y ?? 0
	);
	await page.goBack();
	await expect(viewer).toBeHidden();
	await expect(tile).toBeVisible();
	await context.close();
});

test("an item whose model fails keeps its picture and says so (#2037)", async ({
	browser,
}) => {
	const { context, page } = await openInventory(browser, { models: false });
	await hoverTile(page);
	await pressInspect(page);
	const viewer = viewerOf(page);
	await expect(viewer.locator('[data-inspect="failed"]')).toBeVisible(DRAWN);
	await expect(
		viewer.getByText("can't be shown in 3D here", { exact: false })
	).toBeVisible();
	await expect(viewer.locator("img").first()).toBeVisible();
	await viewer.getByRole("button", { name: "Close" }).click();
	await expect(viewer).toBeHidden();
	await context.close();
});

test("an item without a model opens its moving preview large (#2037)", async ({
	browser,
}) => {
	const { api, context, page } = await openSession(browser, "user");
	await page.setViewportSize({ height: 900, width: 1440 });
	await clearRewards(api);
	// A Prefix Divider: its preview is the chat box.
	await page.goto("/inventory/me?q=Golden+Arrow");
	await hoverTile(page, page.locator("main [data-item-hover]").first());
	await expect(cardOf(page)).toContainText("Golden Arrow");
	await pressInspect(page);
	const viewer = viewerOf(page);
	await expect(viewer.locator('[data-inspect="ready"]')).toBeVisible();
	await expect(cardOf(page)).toBeHidden();
	// Nothing to turn: no zoom buttons.
	await expect(viewer.getByRole("button", { name: "Zoom in" })).toHaveCount(0);
	await page.goBack();
	await expect(viewer).toBeHidden();
	await context.close();
});

/** The Soldier with a red Burning Flames Team Captain and the Conga, and a
 * Rocket Launcher in a skin. */
const TF2_ITEMS =
	"/loadout/builder?c=soldier&primary=18-k3-w2&cosmetic1=378-pb8383b-u13&taunt=1118";

test("TF2 items open on their class, a weapon in its skin too (#2037)", async ({
	browser,
}) => {
	test.setTimeout(240_000);
	const { context, page } = await openSession(browser, "user");
	await page.setViewportSize({ height: 900, width: 1440 });
	await liveModels(page);
	await page.goto(TF2_ITEMS);
	const slotOf = (slot: RegExp) => page.getByRole("button", { name: slot });
	const viewer = viewerOf(page);
	for (const slot of [/^Cosmetic 1: /, /^Taunt 1: /, /^Primary: /]) {
		await hoverTile(page, pictureOf(slotOf(slot)));
		const spot = await scrollOf(page);
		await pressInspect(page);
		await expect(viewer.locator('[data-inspect="ready"]')).toBeVisible(DRAWN);
		await page.keyboard.press("Escape");
		// The model draws without a graphics card here, so the key waits its turn.
		await expect(viewer).toBeHidden(DRAWN);
		expect(await scrollOf(page)).toBe(spot);
	}
	await context.close();
});
