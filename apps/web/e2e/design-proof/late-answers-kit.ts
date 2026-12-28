// What the walks of windows with an old state share: items given to a demo
// player, a request that waits until the walk lets it go, and one picture.
import {
	expect,
	type Locator,
	type Page,
	type Request,
	type Response,
} from "@playwright/test";

import { ROLE_USERS, type SessionRole } from "../env";
import type { Api } from "../flows/helpers";
import { DESKTOP, shoot as shootPage } from "../new-marks/kit";
import { onlyLocal, SLOW } from "../social-proof/kit";
import { inDatabase } from "../two-step/kit";

/** Long enough for a button that has to be held. */
const HOLD_MS = 1500;
const SPECIAL = /[.*+?^${}()|[\]\\]/g;
const GRANTED = /granted=(.+)/;
const COUNTED = /copies=(\d+)/;

/** One copy of each of the first COUNT items of NAMES that KEY never had. */
const GRANT = `
	const { grantItems } = await import("./src/services/inventory/items");
	const names = JSON.parse(process.env.NAMES);
	const userId = user._id;
	const known = new Set();
	for (const model of [
		db.InventoryItemModel,
		db.CollectionSlotModel,
		db.LoadoutSlotModel,
	]) {
		for (const id of await model.distinct("itemId", { userId })) {
			known.add(String(id));
		}
	}
	const defs = await db.StoreItemModel.find({
		name: { $in: names },
		quality: { $ne: "Titanium" },
	}).lean();
	const spare = names
		.map((name) => defs.find((def) => def.name === name))
		.filter((def) => def && !known.has(String(def._id)))
		.slice(0, Number(process.env.COUNT));
	const given = [];
	for (const def of spare) {
		const [id] = await grantItems(
			{ steamId: user.steamId, userId },
			def._id,
			1,
			undefined,
			{ cause: { origin: "drop" } }
		);
		given.push({
			id: String(id),
			itemId: String(def._id),
			name: def.name,
			quality: def.quality,
		});
	}
	console.log("granted=" + JSON.stringify(given));
`;
const CHANGE = `
	const { matchedCount } = await db.StoreItemModel.updateOne(
		{ name: process.env.NAME, quality: { $ne: "Titanium" } },
		{ $set: JSON.parse(process.env.SET) }
	);
	if (matchedCount !== 1) {
		throw new Error("no item " + process.env.NAME);
	}
`;
const TITANIUM = `
	const defs = await db.StoreItemModel.find({
		name: { $regex: process.env.NAME },
		quality: "Titanium",
	}).lean();
	const copies = await db.InventoryItemModel.countDocuments({
		itemId: { $in: defs.map((def) => def._id) },
		userId: user._id,
	});
	console.log("copies=" + copies);
`;

export interface Copy {
	/** The copy in the inventory. */
	id: string;
	itemId: string;
	name: string;
	quality: string;
}

/** Gives a demo player `count` items they never had, one copy of each. */
export function grant(
	role: SessionRole,
	names: readonly string[],
	count = 1
): Copy[] {
	onlyLocal();
	const said = inDatabase("give items", GRANT, {
		COUNT: String(count),
		KEY: ROLE_USERS[role],
		NAMES: JSON.stringify(names),
	});
	const given = JSON.parse(GRANTED.exec(said)?.[1] ?? "[]") as Copy[];
	expect(given, `${role} has every one of ${names.join(", ")}`).toHaveLength(
		count
	);
	return given;
}

/** Changes an item of the catalogue, as staff do while a page is open. */
export function changeItem(name: string, set: Record<string, unknown>): void {
	onlyLocal();
	inDatabase("change an item", CHANGE, {
		KEY: ROLE_USERS.user,
		NAME: name,
		SET: JSON.stringify(set),
	});
}

/** How many Titanium copies of an item a demo player has. */
export function titaniumCopies(role: SessionRole, name: string): number {
	const said = inDatabase("count Titanium copies", TITANIUM, {
		KEY: ROLE_USERS[role],
		NAME: name,
	});
	return Number(COUNTED.exec(said)?.[1]);
}

export const named = (name: string) =>
	new RegExp(name.replace(SPECIAL, "\\$&"));

/** The tile or button of an item. */
export const tile = (within: Locator | Page, { name }: Pick<Copy, "name">) =>
	within.getByRole("button", { name: named(name) });

/** How many copies of an item are in the player's inventory now. */
export async function copiesOf(api: Api, itemId: string): Promise<number> {
	const { body, status } = await api.get<{ counts: Record<string, number> }>(
		"/api/commerce/owned"
	);
	expect(status).toBe(200);
	return body.counts[itemId] ?? 0;
}

/** Keeps every request to `url` waiting until `release`. */
export async function keepWaiting(page: Page, url: string) {
	const sent: Request[] = [];
	let release = () => {
		// Set below, before any request can come.
	};
	const open = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(url, async (route) => {
		sent.push(route.request());
		await open;
		await route.continue();
	});
	return { release, sent };
}

/** The next answer to a write whose path ends like this. */
export const answerTo = (page: Page, path: RegExp): Promise<Response> =>
	page.waitForResponse(
		(r) =>
			r.request().method() === "POST" && path.test(new URL(r.url()).pathname),
		SLOW
	);

export const keyOf = (sent: Request | undefined) =>
	sent?.headers()["idempotency-key"];

/** Holds a "Hold to …" button down until it acts. */
export const hold = (button: Locator) => button.click({ delay: HOLD_MS });

/** Dark and light; the pointer on `keep` holds a message on the screen. */
export async function picture(
	page: Page,
	name: string,
	{
		keep,
		sizes = [DESKTOP],
	}: { keep?: Locator; sizes?: { height: number; width: number }[] } = {}
): Promise<void> {
	await keep?.first().hover();
	await shootPage(page, name, sizes, { suite: "design-proof" });
}
