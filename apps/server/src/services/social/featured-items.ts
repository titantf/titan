// Featured items (#1430, #1613): the items of a player's Featured Items card. Only
// the choice is stored (Profile.settings.featuredItems); what the player has
// is read each time, so an item that was sold is gone from the card at once.
// Which items count and the automatic set: @hype/contracts/featured-items. An
// item shows what the player's copy of it has (#1621), but not to visitors when
// the inventory is private.
import {
	BOUNTY_HEAD_ITEM_TYPE,
	BOUNTY_HEAD_LEGACY_ID,
	TROPHY_SHELF_LIMIT,
} from "@hype/contracts/bounty-head-item";
import {
	FEATURED_ITEM_QUALITIES,
	FEATURED_ITEM_TYPES,
	FEATURED_ITEMS_MAX,
	type FeaturedItem,
	type FeaturedItemsSettings,
	featuredItemsShown,
	pickedItems,
	rarestFirst,
} from "@hype/contracts/featured-items";
import { itemEffectOf } from "@hype/contracts/item-effects";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import {
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import { HttpError } from "../../lib/errors";
import { itemImageUrl } from "../inventory/catalog";
import { storeCatalog } from "../inventory/catalog-cache";
import { MARK_FIELDS } from "../inventory/copy-marks";
import { copyViews, type StoredCopy } from "../inventory/item-copies";
import {
	CHANGED_LOOK,
	type Mark,
	markedCopies,
} from "../inventory/marked-copies";
import { wornCopyOf } from "../inventory/worn-copy";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";

type ObjectIdT = mongoose.Types.ObjectId;

const ITEM_FIELDS = "name image quality type function";

const toFeaturedItem = (i: {
	_id: unknown;
	function?: string | null;
	image?: string | null;
	name: string;
	quality?: string | null;
	type?: string | null;
}): FeaturedItem => ({
	...(i.function && itemEffectOf(i.type) ? { function: i.function } : {}),
	id: String(i._id),
	image: itemImageUrl(i.image),
	name: i.name,
	quality: i.quality ?? "",
	type: i.type ?? "",
});

/** On the profile's own shelves: the medals (#1478) and the trophies (#52). */
const OWN_SHELF: readonly string[] = [BOUNTY_HEAD_ITEM_TYPE, MEDAL_ITEM_TYPE];

/** Whether an item the player has is in the automatic set. */
const isAutomatic = (item: FeaturedItem): boolean =>
	!OWN_SHELF.includes(item.type) &&
	(FEATURED_ITEM_QUALITIES.includes(item.quality) ||
		FEATURED_ITEM_TYPES.includes(item.type));

/**
 * The definitions the player has a copy of, all of them or those in `among`.
 * Emptied stacks are deleted in the same transaction, but legacy rows may
 * still carry 0; a Gift Wrap present does not say what is in it (#1351).
 */
const ownedIds = (userId: ObjectIdT, among?: readonly ObjectIdT[]) =>
	InventoryItemModel.distinct("itemId", {
		...(among ? { itemId: { $in: [...among] } } : {}),
		quantity: { $gt: 0 },
		userId,
		...NOT_WRAPPED,
	});

const COPY_FIELDS = { ...MARK_FIELDS, itemId: 1, userId: 1 } as const;

interface OwnCopy extends StoredCopy {
	_id: ObjectIdT;
}

/**
 * What the viewer sees of the copies: nothing, what they have, or as their
 * owner which copy each one is as well (#5084).
 */
export type CopiesShown = boolean | "own";

/**
 * `items` (definitions) with what the player's copy of each has (#1621). Of
 * several copies it is the one they would wear, never a present. With `marks`
 * only the copies that have one are read; `picked` is the copy a slot holds.
 */
export async function withOwnCopies(
	userId: ObjectIdT,
	items: readonly FeaturedItem[],
	{
		copies = true,
		marks = [],
		picked,
	}: { copies?: CopiesShown; marks?: readonly Mark[]; picked?: unknown } = {}
): Promise<FeaturedItem[]> {
	const idOf = (id: unknown) =>
		copies === "own" ? { copyId: String(id) } : {};
	// A bounty head is its copy already.
	const heads = items.map((item) =>
		item.itemId ? { ...item, ...idOf(item.id) } : item
	);
	const ids = items.flatMap((item) => (item.itemId ? [] : [item.id]));
	if (ids.length === 0) {
		return heads;
	}
	const own = {
		itemId: { $in: ids },
		quantity: { $gt: 0 },
		userId,
		...NOT_WRAPPED,
	};
	const rows =
		marks.length > 0
			? await markedCopies<OwnCopy>(own, marks, COPY_FIELDS)
			: await InventoryItemModel.find(own, COPY_FIELDS)
					.sort({ _id: 1 })
					.lean<OwnCopy[]>();
	const best = [
		...Map.groupBy(rows, (row) => String(row.itemId)).values(),
	].flatMap((same) => wornCopyOf(same, picked) ?? []);
	const views = await copyViews(best, null);
	const viewOf = new Map(
		best.map(
			(row, i) =>
				[String(row.itemId), { ...views[i], ...idOf(row._id) }] as const
		)
	);
	return heads.map((item) =>
		item.itemId ? item : { ...item, ...viewOf.get(item.id) }
	);
}

/**
 * Of these players, the ones with a copy of an item of the automatic set: their
 * Featured Items card has something on it.
 */
export async function withAutomaticItems(
	userIds: readonly ObjectIdT[]
): Promise<Set<string>> {
	if (userIds.length === 0) {
		return new Set();
	}
	const items = [...(await storeCatalog()).values()].flatMap((item) =>
		isAutomatic(toFeaturedItem(item))
			? [new mongoose.Types.ObjectId(item.id)]
			: []
	);
	const owners = await InventoryItemModel.distinct("userId", {
		itemId: { $in: items },
		quantity: { $gt: 0 },
		userId: { $in: [...userIds] },
		...NOT_WRAPPED,
	});
	return new Set(owners.map(String));
}

/**
 * The items with these ids, from the copy of the store in memory (#1459). Ids
 * that copy does not have, such as those of an item made a moment ago, are
 * asked for by id: a legacy row whose item is gone never reloads the store.
 */
export async function storedItems(
	ids: readonly ObjectIdT[]
): Promise<FeaturedItem[]> {
	if (ids.length === 0) {
		return [];
	}
	const catalog = await storeCatalog();
	const unknown = ids.filter((id) => !catalog.has(String(id)));
	const fresh =
		unknown.length > 0
			? await StoreItemModel.find({ _id: { $in: unknown } })
					.select(ITEM_FIELDS)
					.lean()
			: [];
	const known = ids.flatMap((id) => catalog.get(String(id)) ?? []);
	return [...known, ...fresh].map(toFeaturedItem);
}

/**
 * The items of the automatic set. Which items the player has comes from the
 * {userId, itemId, _id} index alone; only the rows of the few that count are
 * read, never the whole backpack.
 */
async function automaticItems(userId: ObjectIdT): Promise<FeaturedItem[]> {
	const had = await InventoryItemModel.distinct("itemId", { userId });
	const featured = (await storedItems(had)).filter(isAutomatic);
	if (featured.length === 0) {
		return [];
	}
	const owned = new Set(
		(
			await ownedIds(
				userId,
				featured.map(({ id }) => new mongoose.Types.ObjectId(id))
			)
		).map(String)
	);
	return featured.filter(({ id }) => owned.has(id));
}

/** Items the player has, by definition: all of them, or those in `among`. */
async function definitionsOf(
	userId: ObjectIdT,
	among?: readonly ObjectIdT[]
): Promise<FeaturedItem[]> {
	const ids = await ownedIds(userId, among);
	if (ids.length === 0) {
		return [];
	}
	const items = await StoreItemModel.find({
		_id: { $in: ids },
		// Every head is one definition: a head is picked as its copy.
		type: { $ne: BOUNTY_HEAD_ITEM_TYPE },
	})
		.select(ITEM_FIELDS)
		.lean();
	return items.map(toFeaturedItem);
}

/** The bounty heads the player has, newest first, or those in `among`. */
async function headsOf(
	userId: ObjectIdT,
	among?: readonly ObjectIdT[]
): Promise<FeaturedItem[]> {
	const definition = await StoreItemModel.findOne({
		legacyId: BOUNTY_HEAD_LEGACY_ID,
	})
		.select(ITEM_FIELDS)
		.lean();
	if (!definition) {
		return [];
	}
	const rows = await InventoryItemModel.find(
		{
			...(among ? { _id: { $in: [...among] } } : {}),
			"bountyHead.claimEventId": { $type: "string" },
			itemId: definition._id,
			userId,
			...NOT_WRAPPED,
		},
		COPY_FIELDS
	)
		.sort({ "bountyHead.claimedAt": -1 })
		.limit(TROPHY_SHELF_LIMIT)
		.lean<OwnCopy[]>();
	const views = await copyViews(rows, null);
	const item = toFeaturedItem(definition);
	return rows.flatMap((row, i) => {
		const copy = views[i];
		return copy?.head
			? [{ ...item, ...copy, id: String(row._id), itemId: item.id }]
			: [];
	});
}

/** The picked items the player still has, in order; only those are read. */
async function pickedOf(
	userId: ObjectIdT,
	saved: readonly string[] | null | undefined
): Promise<FeaturedItem[]> {
	const ids = (saved ?? [])
		.filter(isObjectIdString)
		.map((id) => new mongoose.Types.ObjectId(id));
	if (ids.length === 0) {
		return [];
	}
	const [items, heads] = await Promise.all([
		definitionsOf(userId, ids),
		headsOf(userId, ids),
	]);
	return pickedItems([...items, ...heads], saved);
}

/**
 * What a profile's Featured Items card shows. `copies` is false for a visitor
 * of a player whose inventory is private (not for staff): they see the items,
 * and of a bounty head whose it is, but nothing else about the copies. The
 * owner is told which copy each one is, for what its card can do with it.
 */
export async function featuredItems(
	userId: ObjectIdT,
	saved: readonly string[] | null | undefined,
	copies: CopiesShown
): Promise<FeaturedItem[]> {
	const picked = await pickedOf(userId, saved);
	const items =
		picked.length > 0
			? picked
			: featuredItemsShown(await automaticItems(userId), null);
	return copies
		? await withOwnCopies(userId, items, { copies })
		: items.map(({ gift: _gift, level: _level, ...item }) => item);
}

interface FeaturedProfile {
	settings?: { featuredItems?: string[] | null } | null;
	userId: ObjectIdT;
}

async function loadOwner(userId: string): Promise<FeaturedProfile> {
	const profile = await ProfileModel.findOne({ userId })
		.select({ "settings.featuredItems": 1, userId: 1 })
		.lean<FeaturedProfile>();
	if (!profile) {
		throw socialNotFound("This profile does not exist.");
	}
	return profile;
}

async function settingsOf(
	userId: ObjectIdT,
	saved: readonly string[] | null | undefined
): Promise<FeaturedItemsSettings> {
	const [items, heads, picked] = await Promise.all([
		definitionsOf(userId),
		headsOf(userId),
		pickedOf(userId, saved),
	]);
	const known = new Set([...items, ...heads].map(({ id }) => id));
	const owned = [
		...items,
		...heads,
		// A picked head older than the newest ones stays in the list.
		...picked.filter(({ id }) => !known.has(id)),
	];
	const [choices, shown] = await Promise.all([
		// The whole backpack: only the copies that look different are read.
		withOwnCopies(userId, rarestFirst(owned), { marks: CHANGED_LOOK }),
		withOwnCopies(
			userId,
			featuredItemsShown(owned, saved, owned.filter(isAutomatic)),
			{ copies: "own" }
		),
	]);
	return { choices, items: picked.map(({ id }) => id), shown };
}

/** The owner's picker: their choice and everything they can pick. */
export async function featuredItemsSettings(
	userId: string
): Promise<FeaturedItemsSettings> {
	const profile = await loadOwner(userId);
	return settingsOf(profile.userId, profile.settings?.featuredItems);
}

/**
 * Saves the owner's choice; none is the automatic set. Throws 400
 * VALIDATION_ERROR for too many, a repeat, or an item the player does not
 * have (`details.items`), and saves nothing.
 */
export async function saveFeaturedItems(
	userId: string,
	items: readonly string[]
): Promise<FeaturedItemsSettings> {
	const profile = await loadOwner(userId);
	if (items.length > FEATURED_ITEMS_MAX) {
		throw new HttpError(
			400,
			"VALIDATION_ERROR",
			`Pick at most ${FEATURED_ITEMS_MAX} items.`
		);
	}
	if (new Set(items).size !== items.length) {
		throw new HttpError(400, "VALIDATION_ERROR", "Pick each item once.");
	}
	const picked = await pickedOf(profile.userId, items);
	const known = new Set(picked.map(({ id }) => id));
	const wrong = items.filter((id) => !known.has(id));
	if (wrong.length > 0) {
		throw new HttpError(
			400,
			"VALIDATION_ERROR",
			"You can only feature an item you have.",
			{ items: wrong }
		);
	}
	await ProfileModel.updateOne(
		{ userId: profile.userId },
		items.length > 0
			? { $set: { "settings.featuredItems": items } }
			: { $unset: { "settings.featuredItems": 1 } }
	);
	return settingsOf(profile.userId, items);
}
