/**
 * What the share cards of a player's inventory and collection show (#435),
 * and whether a player's items may be named outside the site at all.
 * The API refuses a private inventory and a private profile, but not the items
 * of a player who is banned: `ownerIsOpen` checks that here.
 */
import { plainPlayerName, plainText } from "@hype/contracts/colour-codes";
import type {
	CollectionItem,
	CollectionResponse,
	InventoryOwner,
	InventoryPage,
	InventoryRow,
} from "@hype/contracts/inventory";
import {
	ITEM_QUALITIES,
	normalizeQuality,
	qualityColor,
} from "@hype/contracts/items";
import type { PlayerBanHistory } from "@hype/contracts/public-bans";

import { brandCardStill } from "@/components/items/brand-cards/spec";
import { formatCredits } from "@/lib/format";
import { describe } from "@/lib/seo";
import { listOf } from "@/lib/seo-schema-content";

import type { DetailArt, DetailCardModel, DetailItem } from "./detail-card";
import { GRID_MAX } from "./detail-layout";
import { cardRead } from "./read";
import { clampText, countOf, formatCount } from "./text";

/** Seconds a read is reused: short, a player can go private at any time. */
export const PRIVACY_REVALIDATE = 300;
/** Stacks of the same item in one read, the most the API sends. */
const STACKS_READ = 500;
/** Reads at most to add up a value: 2,500 different items with a price. */
const PAGES_READ = 5;
/** Items priced in gems (commerce/items.ts): their price is not in credits. */
const GEM_ITEM = /exppack|plus|^item_cheatcode_/i;
const KEY_MAX = 64;
const NAMED_ITEMS = 3;
const NAMED_QUALITIES = 3;
/** Figures at the bottom of a card. */
const FACTS_MAX = 3;
/** Longest name an alt text or a line of the card carries. */
const NAME_MAX = 60;

/** The signed-out answer that says whether a player is banned. */
export interface OwnerReads {
	bans: PlayerBanHistory | null;
}

/** A player's name without colour codes, for titles and cards. */
export const ownerName = (owner: Pick<InventoryOwner, "name">): string =>
	plainPlayerName(owner.name) || "A player";

/**
 * True when a signed-out visitor may see this player's items: the inventory
 * and the profile are public and no site-wide ban is in force. A read that
 * failed counts as no, and so does an answer without `privateProfile` (an API
 * from before it had one).
 */
export function isOpenOwner(
	owner: Pick<InventoryOwner, "privateInventory" | "privateProfile">,
	{ bans }: OwnerReads
): boolean {
	if (owner.privateInventory || owner.privateProfile !== false || !bans) {
		return false;
	}
	return !bans.items.some((ban) => ban.allServers && ban.status === "active");
}

export async function readOwner({
	steamId,
}: Pick<InventoryOwner, "steamId">): Promise<OwnerReads> {
	const bans = await cardRead<PlayerBanHistory>(
		`/api/social/profiles/${encodeURIComponent(steamId)}/bans`,
		PRIVACY_REVALIDATE
	);
	return { bans };
}

/** `isOpenOwner` with its read, for the pages' search text. */
export const ownerIsOpen = async (owner: InventoryOwner): Promise<boolean> =>
	!(owner.privateInventory || owner.privateProfile) &&
	isOpenOwner(owner, await readOwner(owner));

const rankOf = (quality: string): number => {
	const known = normalizeQuality(quality);
	return known ? ITEM_QUALITIES.indexOf(known) : -1;
};

/**
 * The best different items: highest price first, then the rarest. A wrapped
 * present is left out, since its row names the item inside.
 */
export function bestItems(rows: readonly InventoryRow[]): InventoryRow[] {
	const byItem = new Map<string, InventoryRow>();
	for (const row of rows) {
		if (!(row.wrap || byItem.has(row.itemId))) {
			byItem.set(row.itemId, row);
		}
	}
	return [...byItem.values()]
		.sort((a, b) => b.price - a.price || rankOf(b.quality) - rankOf(a.quality))
		.slice(0, GRID_MAX);
}

/**
 * What the player's items cost in the shop together, in cents. `pages` hold
 * a row for each stack, highest price first. Null when it is not known in
 * full (a page is missing, or more follow with a price) and when it is 0.
 */
export function shopValue(
	pages: readonly (InventoryPage | null)[]
): number | null {
	const rows: InventoryRow[] = [];
	for (const page of pages) {
		if (!page) {
			return null;
		}
		rows.push(...page.items);
	}
	const whole = pages.length >= (pages[0]?.pages ?? 1);
	if (!whole && (rows.at(-1)?.price ?? 0) > 0) {
		return null;
	}
	let cents = 0;
	for (const row of rows) {
		if (!(row.wrap || GEM_ITEM.test(row.function))) {
			cents += row.price * row.count;
		}
	}
	return cents > 0 ? cents : null;
}

/** The rarest items of a collection book, one of each. */
export function bestCollected({
	sections,
}: CollectionResponse): CollectionItem[] {
	const byItem = new Map<string, CollectionItem>();
	for (const item of sections.flatMap((section) => section.items)) {
		if (item.owned && !byItem.has(item.itemId)) {
			byItem.set(item.itemId, item);
		}
	}
	return [...byItem.values()]
		.sort((a, b) => rankOf(b.quality) - rankOf(a.quality))
		.slice(0, GRID_MAX);
}

type Pictured = Pick<InventoryRow, "image" | "name" | "quality">;

/** An item on its quality colour. */
export const tileOf = ({ image, name, quality }: Pictured): DetailItem => ({
	color: qualityColor(quality),
	src: brandCardStill(image, name) ?? image,
});

/** The items as a grid on their quality colours; the avatar without any. */
const artOf = (owner: InventoryOwner, items: readonly Pictured[]): DetailArt =>
	items.length === 0
		? { kind: "avatar", src: owner.avatar || null }
		: { items: items.map(tileOf), kind: "items" };

const personOf = (owner: InventoryOwner) => ({
	avatar: owner.avatar || null,
	name: ownerName(owner),
});

/** The first different names; an item whose name is only colour codes has none. */
const namesOf = (items: readonly Pictured[]): string => {
	const names = items
		.map((item) => clampText(plainText(item.name), NAME_MAX).trim())
		.filter(Boolean);
	return listOf([...new Set(names)].slice(0, NAMED_ITEMS));
};

const valueFact = (value: number | null) =>
	value === null ? [] : [{ label: "Shop value", value: formatCredits(value) }];

/**
 * A player's inventory: their best items, how many they have and what those
 * cost in the shop (`value` in cents, null when it is not known).
 */
export function inventoryCard(
	{ facets, items, owner, summary }: InventoryPage,
	value: number | null,
	reads: OwnerReads
): DetailCardModel | null {
	if (!isOpenOwner(owner, reads)) {
		return null;
	}
	const best = bestItems(items);
	const names = namesOf(best);
	const worth =
		value === null ? "" : ` worth ${formatCredits(value)} in the shop`;
	const total = countOf(summary.total, "item");
	const alt = `${ownerName(owner)}'s inventory on titan.tf: ${total}${worth}`;
	const rarest = (facets?.qualities ?? []).map(({ count, value: quality }) => ({
		label: quality,
		value: formatCount(count),
	}));
	return {
		alt: names ? `${alt}, the best are ${names}` : alt,
		art: artOf(owner, best),
		facts: [
			{
				label: summary.total === 1 ? "Item" : "Items",
				value: formatCount(summary.total),
			},
			...valueFact(value),
			...rarest,
		].slice(0, FACTS_MAX),
		kind: "Inventory",
		person: personOf(owner),
		text: names ? `Best items: ${names}.` : null,
		title: "Inventory",
	};
}

/** The line that stands for a collection's picture, without the item names. */
export function collectionAltText({
	count,
	owner,
	percent,
	total,
	view,
}: CollectionResponse): string {
	const [what, owns] = view === "book" ? ["book", ""] : ["checklist", "owns "];
	const line = `${formatCount(count)} of ${countOf(total, "item")}`;
	return `${ownerName(owner)}'s collection ${what} on titan.tf: ${owns}${line} (${Math.floor(percent)}%)`;
}

/**
 * A player's collection book: how much of it they have and the rarest items
 * in it. An item in the book has left the inventory and has no price here,
 * so there is no value.
 */
export function collectionCard(
	book: CollectionResponse,
	reads: OwnerReads
): DetailCardModel | null {
	const { count, owner, percent, sections, total } = book;
	if (!isOpenOwner(owner, reads)) {
		return null;
	}
	const sets = sections.filter((section) => section.total > 0).length;
	const done = `${Math.floor(percent)}%`;
	const line = `${formatCount(count)} of ${countOf(total, "item")}`;
	return {
		alt: collectionAltText(book),
		art: artOf(owner, bestCollected(book)),
		facts: [
			{ label: "Collected", value: formatCount(count) },
			{ label: "Complete", value: done },
			{ label: sets === 1 ? "Set" : "Sets", value: formatCount(sets) },
		],
		kind: "Collection",
		person: personOf(owner),
		text: `${line} collected.`,
		title: "Collection book",
	};
}

/**
 * What a player owns of the collection right now. The grid and the value come
 * from their inventory (`page`): the checklist counts a wrapped present as
 * owned, so its rows could tell what is inside one.
 */
export function checklistCard(
	list: CollectionResponse,
	page: InventoryPage,
	value: number | null,
	reads: OwnerReads
): DetailCardModel | null {
	const { count, owner, percent, total } = list;
	if (!isOpenOwner(owner, reads)) {
		return null;
	}
	const done = `${Math.floor(percent)}%`;
	const line = `${formatCount(count)} of ${countOf(total, "item")}`;
	return {
		alt: collectionAltText(list),
		art: artOf(owner, bestItems(page.items)),
		facts: [
			{ label: "Owned", value: formatCount(count) },
			{ label: "Complete", value: done },
			...valueFact(value),
		],
		kind: "Collection",
		person: personOf(owner),
		text: `Owns ${line}.`,
		title: "Collection checklist",
	};
}

/**
 * "Heavy's inventory on titan.tf: 1,204 items, among them 3 Titanium,
 * 12 Lost and 40 Exotic."
 */
export function inventoryDescription({
	facets,
	owner,
	summary,
}: InventoryPage): string {
	const rarest = (facets?.qualities ?? [])
		.slice(0, NAMED_QUALITIES)
		.map(({ count, value }) => `${formatCount(count)} ${value}`);
	const among = rarest.length > 0 ? `, among them ${listOf(rarest)}` : "";
	return describe(
		`${ownerName(owner)}'s inventory on titan.tf: ${countOf(summary.total, "item")}${among}.`
	);
}

/** The segment as the page reads it; null for "me" and what no key can be. */
export function userKey(segment: string | undefined): string | null {
	let key = segment ?? "";
	try {
		key = decodeURIComponent(key);
	} catch {
		return null;
	}
	key = key.trim();
	return key && key !== "me" && key.length <= KEY_MAX
		? encodeURIComponent(key)
		: null;
}

/**
 * One page of the player's stacks, highest price first. Null when the
 * inventory is private. This mode leaves out presents someone else wrapped.
 */
const readStacks = (key: string, page: number) =>
	cardRead<InventoryPage>(
		`/api/inventory/users/${key}/items?mode=group&order=5&limit=${STACKS_READ}&page=${page}`,
		PRIVACY_REVALIDATE
	);

/** The first page of stacks and the value of all of them. */
async function readItems(
	key: string
): Promise<{ page: InventoryPage; value: number | null } | null> {
	const page = await readStacks(key, 1);
	if (!page) {
		return null;
	}
	// Past an item without a price nothing adds to the value.
	const more =
		(page.items.at(-1)?.price ?? 0) > 0
			? Math.min(page.pages, PAGES_READ) - 1
			: 0;
	const rest = await Promise.all(
		Array.from({ length: Math.max(0, more) }, (_, i) => readStacks(key, i + 2))
	);
	return { page, value: shopValue([page, ...rest]) };
}

/** `/inventory/<user>`: any SteamID form, a legacy id or a custom URL. */
export async function loadInventory(
	segment: string | undefined
): Promise<DetailCardModel | null> {
	const key = userKey(segment);
	const read = key ? await readItems(key) : null;
	return read
		? inventoryCard(read.page, read.value, await readOwner(read.page.owner))
		: null;
}

const readCollection = (key: string, view: CollectionResponse["view"]) =>
	cardRead<CollectionResponse>(
		`/api/inventory/collection/${key}?view=${view}`,
		PRIVACY_REVALIDATE
	);

/** `/collection/<user>`. */
export async function loadCollection(
	segment: string | undefined
): Promise<DetailCardModel | null> {
	const key = userKey(segment);
	const book = key ? await readCollection(key, "book") : null;
	return book ? collectionCard(book, await readOwner(book.owner)) : null;
}

/** `/collection/<user>/checklist`. */
export async function loadChecklist(
	segment: string | undefined
): Promise<DetailCardModel | null> {
	const key = userKey(segment);
	if (!key) {
		return null;
	}
	const [list, read] = await Promise.all([
		readCollection(key, "checklist"),
		readItems(key),
	]);
	return list && read
		? checklistCard(list, read.page, read.value, await readOwner(list.owner))
		: null;
}
