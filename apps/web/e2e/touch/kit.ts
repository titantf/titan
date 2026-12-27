// What the touch walks (#2888, #2887) need besides a browser: a player with
// pets, a tablet's Safari with a finger, and the question they all ask, whether
// the page still scrolls.
import {
	type Browser,
	expect,
	type Locator,
	type Page,
} from "@playwright/test";

import { BASE_URL, ROLE_USERS, storageStateFor } from "../env";
import { routeDemoCdn } from "../fixtures";
import { inDatabase } from "../two-step/kit";

export const PHONE = { height: 844, width: 390 };
/** An iPad mini, upright (it gets the phone layout) and on its side. */
export const UPRIGHT = { height: 1133, width: 744 };
export const SIDEWAYS = { height: 744, width: 1133 };

/** More than one screen of the picker. */
const PETS = 24;
const GIVE_PETS = `
	const { givePet } = await import("./src/services/inventory/pets/testing");
	const owner = { steamId: user.steamId, userId: String(user._id) };
	// Each worker of the run asks for them: the later ones find them here.
	const has = await db.InventoryItemModel.countDocuments({
		"pet.name": { $regex: "^Touch " },
		userId: user._id,
	});
	for (let i = has; i < ${PETS}; i += 1) {
		await givePet(owner, {
			gender: i % 2 ? "male" : "female",
			name: "Touch " + i,
			species: 1 + (i % 6),
			xp: 200 + i * 100,
		});
	}
`;
/** The second demo player; the others keep the items their own walks count. */
const PLAYER = "user2";

export const givePets = () =>
	inDatabase("give pets", GIVE_PETS, { KEY: ROLE_USERS[PLAYER] });

/** A page long enough to scroll, whatever is on it. */
const makeLong = (page: Page) =>
	page.evaluate(() => {
		document.body.style.paddingBottom = "2500px";
	});

export async function open(
	browser: Browser,
	path: string,
	viewport: { height: number; width: number }
): Promise<Page> {
	const context = await browser.newContext({
		baseURL: BASE_URL,
		hasTouch: true,
		storageState: storageStateFor(PLAYER),
		viewport,
	});
	const page = await context.newPage();
	await routeDemoCdn(page);
	await page.goto(path);
	await page.waitForLoadState("networkidle").catch(() => undefined);
	await makeLong(page);
	return page;
}

/** The open window on top. */
export const windowOf = (page: Page) =>
	page.locator('[role="dialog"][data-open]').last();

/** Every window is shut, and the page moves both ways. */
export async function expectScrolls(page: Page): Promise<void> {
	await expect(page.locator('[role="dialog"][data-open]')).toHaveCount(0);
	const { height, width } = page.viewportSize() ?? UPRIGHT;
	await page.mouse.move(width / 2, height / 2);
	const at = () => page.evaluate(() => Math.round(window.scrollY));
	for (const distance of [400, -400]) {
		const before = await at();
		await expect(async () => {
			await page.mouse.wheel(0, distance);
			await page.waitForTimeout(150);
			expect(Math.abs((await at()) - before)).toBeGreaterThan(100);
		}).toPass({ timeout: 20_000 });
	}
}

/** Where it is, once it has stopped sliding in. */
export async function placeOf(at: Locator) {
	await expect(at).toBeVisible();
	let box = await at.boundingBox();
	await expect(async () => {
		const last = box?.y;
		box = await at.boundingBox();
		expect(box?.y).toBe(last);
	}).toPass({ intervals: [100], timeout: 20_000 });
	if (!box) {
		throw new Error("not on the screen");
	}
	return box;
}

/** A finger on the handle of the open drawer pulls it down and lets go. */
export async function pullShut(
	page: Page,
	drawer = windowOf(page)
): Promise<void> {
	const grip = drawer.locator(".drawer-grip, [data-sheet-drag]");
	const box = await placeOf(grip.first());
	const x = box.x + box.width / 2;
	const y = box.y + 8;
	await page.mouse.move(x, y);
	await page.mouse.down();
	// Far enough for the tallest one, and never off the screen.
	const { height } = page.viewportSize() ?? UPRIGHT;
	await page.mouse.move(x, Math.min(y + 260, height - 4), { steps: 12 });
	await page.mouse.up();
}

/** A pet in the picker that can be picked. */
export const petsIn = (picker: Locator) =>
	picker.locator("button[aria-pressed]");

/** The first empty place on the breeding page opens the picker. */
export async function openPicker(page: Page): Promise<Locator> {
	await page
		.getByRole("button", { name: /^Pick a (pet|partner)/ })
		.first()
		.tap();
	const picker = page.getByRole("dialog", { name: /^Pick a / });
	await expect(petsIn(picker).first()).toBeVisible();
	return picker;
}
