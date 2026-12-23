// Item tiles on a system post (#840). A post about items (a lottery
// contribution, the pool a lottery winner took, a giveaway's prizes) shows the
// items themselves under its headline, not only how many there were.
//
// The activity bridge stores which items (./activity-items.ts): `itemRefs`,
// the priciest few, and `itemTotal`, how many there were. The names, pictures
// and links are read here with the page of posts, in one batch, by the rules
// of an item in a text (../core/item-links.ts): a Gift Wrap present stays a
// present, and a copy in a private inventory shows only what kind of item it
// is. Posts from before #840 hold only a count and keep their text.
import { itemTargetHref } from "@hype/contracts/item-mentions";
import { DELETED } from "@hype/db";

import {
	type CopyState,
	copyStates,
	type LinkedItem,
	loadDefinitions,
	PRESENT,
} from "../core/item-links";
import { isObjectIdString } from "./ids";

/** Tiles a post shows; the rest is "+N more". */
export const POST_ITEMS_SHOWN = 6;

/** One stored item: its definition, and its copy when it has a serial. */
export interface PostItemRef {
	/** Left out for a present: the post must not say what is in it. */
	itemId?: string;
	serial?: number;
}

/** Stored on the payload next to the kind's own fields. */
export interface PostItemsPayload {
	itemRefs: PostItemRef[];
	itemTotal: number;
}

/** One tile, as the site's item card takes it (ItemCardProps). */
export interface PostItem {
	fn: string;
	/** The page it opens. */
	href: string;
	/** The definition; empty for a present. */
	id: string;
	image: string;
	name: string;
	quality: string;
	type: string;
}

/** What a post shows under its headline: the tiles and how many more. */
export interface PostItems {
	list: PostItem[];
	more: number;
}

/** What the refs of a page of posts point at. */
export interface PostItemLookup {
	copies: ReadonlyMap<string, CopyState>;
	definitions: ReadonlyMap<string, LinkedItem>;
}

function refOf(raw: unknown): PostItemRef[] {
	const { itemId, serial } = (raw ?? {}) as Record<string, unknown>;
	const ref: PostItemRef = {};
	if (typeof itemId === "string" && isObjectIdString(itemId)) {
		ref.itemId = itemId;
	}
	if (typeof serial === "number" && Number.isSafeInteger(serial)) {
		ref.serial = serial;
	}
	return ref.itemId || ref.serial ? [ref] : [];
}

/** The items a stored payload names, or null when it names none. */
export function storedItems(payloadRaw: unknown): PostItemsPayload | null {
	const p = (payloadRaw ?? {}) as Record<string, unknown>;
	if (!Array.isArray(p.itemRefs)) {
		return null;
	}
	const itemRefs = p.itemRefs.flatMap(refOf).slice(0, POST_ITEMS_SHOWN);
	const total = typeof p.itemTotal === "number" ? Math.floor(p.itemTotal) : 0;
	return itemRefs.length > 0
		? { itemRefs, itemTotal: Math.max(total || 0, itemRefs.length) }
		: null;
}

const tile = (item: LinkedItem, href: string): PostItem => ({
	fn: item.fn,
	href,
	id: item.id,
	image: item.image,
	name: item.name,
	quality: item.quality,
	type: item.type,
});

/** The tile of one item, or null when it may not or cannot be shown. */
function tileOf(ref: PostItemRef, lookup: PostItemLookup): PostItem | null {
	const serial = ref.serial ? String(ref.serial) : "";
	const copy = lookup.copies.get(serial);
	const copyHref = itemTargetHref({ place: "copy", ref: serial });
	if (copy?.wrapped) {
		return copy.privateOwner ? null : tile(PRESENT, copyHref);
	}
	const item = lookup.definitions.get(ref.itemId ?? copy?.itemId ?? "");
	if (!item) {
		return null;
	}
	// Who holds a copy in a private inventory is theirs to say: its tile opens
	// the item's catalog page, not the copy's.
	return tile(
		item,
		copy && !copy.privateOwner
			? copyHref
			: itemTargetHref({ place: "catalog", ref: item.id })
	);
}

/** The tiles of one post; an item that cannot be shown counts as "more". */
export function postItemsOf(
	stored: PostItemsPayload,
	lookup: PostItemLookup
): PostItems | null {
	const list = stored.itemRefs.flatMap((ref) => tileOf(ref, lookup) ?? []);
	return list.length > 0
		? { list, more: Math.max(0, stored.itemTotal - list.length) }
		: null;
}

interface StoredPost {
	_id: unknown;
	deleted?: number;
	payload?: unknown;
}

/**
 * The item tiles of a page of posts, by post id: a few indexed queries for
 * the whole page, none for a page without items. A removed post has none.
 */
export async function loadPostItems(
	posts: readonly StoredPost[]
): Promise<Map<string, PostItems>> {
	const stored = new Map<string, PostItemsPayload>();
	for (const post of posts) {
		const items =
			(post.deleted ?? 0) === DELETED.visible
				? storedItems(post.payload)
				: null;
		if (items) {
			stored.set(String(post._id), items);
		}
	}
	const out = new Map<string, PostItems>();
	if (stored.size === 0) {
		return out;
	}
	const refs = [...stored.values()].flatMap((items) => items.itemRefs);
	const copies = await copyStates([
		...new Set(refs.flatMap((ref) => (ref.serial ? String(ref.serial) : []))),
	]);
	const definitions = await loadDefinitions(
		new Set(
			refs.flatMap(
				(ref) => ref.itemId ?? copies.get(String(ref.serial))?.itemId ?? []
			)
		)
	);
	for (const [id, items] of stored) {
		const shown = postItemsOf(items, { copies, definitions });
		if (shown) {
			out.set(id, shown);
		}
	}
	return out;
}
