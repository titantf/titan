// What the two walks of the wishlist (#4987) share: demo players with a list,
// items and credits, and a window's place and pictures at every size.
import type { OwnWishlist, WishIds } from "@hype/contracts/wishlist";
import {
	type Browser,
	expect,
	type Locator,
	type Page,
} from "@playwright/test";

import { profileHref } from "../../src/config/profile-pages";
import { BASE_URL } from "../env";
import { routeDemoCdn } from "../fixtures";
import { type Api, clearRewards, me, openSession } from "../flows/helpers";
import { DESKTOP, PHONE, shoot } from "../new-marks/kit";
import { expectPlace, onlyLocal, SLOW, write } from "../social-proof/kit";
import { inDatabase, signIn } from "../two-step/kit";

const TABLET = { height: 1180, width: 820 };
const SIZES = [PHONE, TABLET, DESKTOP];
export const LONG = 420_000;
export const WISHLIST = "/api/commerce/wishlist";
export const SETTINGS = "/api/core/player-settings";

export const GIFT = /^Gift/;
export const SEND = /^Send for/;
export const HEART = /^(Add to|Remove from) wishlist$/;

const FIND_ITEMS = `
	const names = JSON.parse(process.env.NAMES);
	const rows = await db.StoreItemModel.find(
		{ name: { $in: names } },
		{ name: 1 }
	).lean();
	const byName = new Map(rows.map((row) => [row.name, String(row._id)]));
	console.log("ids=" + JSON.stringify(names.map((name) => byName.get(name))));
`;
const FOUND = /ids=(\[.*\])/;

/** Plain copies, as if they dropped in game, and credits up to an amount. */
const STOCK = `
	const { applyDeltas, getBalances } = await import("@hype/db/lib/wallet");
	const { grantItems } = await import("./src/services/inventory/items");
	const { credits } = await getBalances(user._id);
	await applyDeltas(
		user._id,
		{ credits: Number(process.env.CREDITS) - credits },
		{ reason: "seed.demo", ref: { type: "Seed" } }
	);
	const owner = { steamId: user.steamId, userId: user._id };
	for (const [name, copies] of JSON.parse(process.env.ITEMS)) {
		const item = await db.StoreItemModel.findOne({ name });
		await grantItems(owner, item._id, copies, undefined, {
			cause: { origin: "drop" },
		});
	}
`;

/** The ids of catalogue items, in the order of their names. */
export function itemIds(key: string, names: readonly string[]): string[] {
	const said = inDatabase("find items", FIND_ITEMS, {
		KEY: key,
		NAMES: JSON.stringify(names),
	});
	const ids: unknown[] = JSON.parse(FOUND.exec(said)?.[1] ?? "[]");
	expect(ids.map(Boolean), names.join()).toEqual(names.map(() => true));
	return ids.map(String);
}

export const stock = (
	key: string,
	credits: number,
	items: readonly (readonly [string, number])[] = []
) =>
	inDatabase("give items and credits", STOCK, {
		CREDITS: String(credits),
		ITEMS: JSON.stringify(items),
		KEY: key,
	});

/** Any demo player, on a desktop. Never on the real site. */
export async function player(
	browser: Browser,
	key: string,
	/** `touch`: a finger, not a mouse (use `tap`). */
	{ touch = false }: { touch?: boolean } = {}
) {
	onlyLocal();
	const session = await openSession(browser, "user", { touch });
	await signIn(session.context, key);
	await session.page.setViewportSize(DESKTOP);
	// "You earned a reward!" would cover the page.
	await clearRewards(session.api);
	const { steamId } = (await me(session.api)).profile;
	return { ...session, key, list: profileHref(steamId, "wishlist"), steamId };
}
export type Player = Awaited<ReturnType<typeof player>>;

/** Nobody is signed in on this page. */
export async function stranger(browser: Browser) {
	const context = await browser.newContext({
		baseURL: BASE_URL,
		viewport: DESKTOP,
	});
	const page = await context.newPage();
	await routeDemoCdn(page);
	return { context, page };
}

const follow = (from: Player, to: Player) =>
	write(from.api, "PUT", `/api/social/follows/${to.steamId}`, {
		following: true,
	});

/** Friends are two players who follow each other. */
export async function befriend(one: Player, other: Player) {
	await follow(one, other);
	await follow(other, one);
}

/** Puts these on the player's list, the first one on top; their ids. */
export async function wish({ api, key }: Player, names: readonly string[]) {
	const ids = itemIds(key, names);
	for (const id of ids) {
		await write(api, "PUT", `${WISHLIST}/items/${id}`);
	}
	await write(api, "PUT", `${WISHLIST}/order`, { itemIds: ids });
	return ids;
}

export const showTo = (
	{ api }: Player,
	wishlist: "everyone" | "friends" | "private"
) => write(api, "PATCH", SETTINGS, { wishlist });

export const writeNote = ({ api }: Player, id: string, note: string) =>
	write(api, "PATCH", `${WISHLIST}/items/${id}`, { note });

export const savedIds = async (api: Api) =>
	(await api.get<WishIds>(`${WISHLIST}/ids`)).body.ids;

export const savedNote = async (api: Api, id: string) =>
	(await api.get<OwnWishlist>(WISHLIST)).body.items.find(
		({ item }) => item.id === id
	)?.note;

export const rowOf = (page: Page, id: string) =>
	page.locator(`[data-row="${id}"]`);

export const rowIds = (page: Page) =>
	page
		.locator("ol [data-row]")
		.evaluateAll((rows) => rows.map((row) => row.getAttribute("data-row")));

export const picture = (page: Page, name: string, at?: Locator) =>
	shoot(page, `wishlist-${name}`, SIZES, { at, suite: "design-proof" });

/** Nothing on the page is wider than the screen. */
export async function expectFits(page: Page) {
	for (const size of SIZES) {
		await page.setViewportSize(size);
		const extra = await page.evaluate(
			() =>
				document.documentElement.scrollWidth -
				document.documentElement.clientWidth
		);
		expect(extra, `wider than ${size.width}`).toBeLessThanOrEqual(0);
	}
}

/** An open window: along the bottom on a phone, mid-screen on wider ones. */
export async function showWindow(page: Page, name: string, dialog: Locator) {
	await expect(dialog).toBeVisible(SLOW);
	await page.setViewportSize(PHONE);
	await expectPlace(dialog, "phone");
	await page.setViewportSize(TABLET);
	await expect
		.poll(async () => {
			const box = await dialog.boundingBox();
			return box ? box.y + box.height : TABLET.height;
		})
		.toBeLessThan(TABLET.height - 12);
	await page.setViewportSize(DESKTOP);
	await expectPlace(dialog, "desktop");
	await picture(page, name);
	await expectFits(page);
}

export async function closeWindow(page: Page, dialog: Locator) {
	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden(SLOW);
}
