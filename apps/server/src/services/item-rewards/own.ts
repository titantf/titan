// The items a player can offer as a reward (#1496): plain copies from their
// own inventory of an item that may be given away. The gift rules decide
// (`giftBlockReason`): medals, Flair and stand-ins for currency are out.
// Equipped and favourited copies stay with the player, and so does a copy
// that is one of a kind (wrapped, an unusual effect, Shiny, a kept weapon, a
// pet, or one with paint, a name, a style or a kill count): the author picks an
// item, not a copy, so it could not be told apart. A copy in an open trade or on
// hold (#483) cannot be given either.
import type { RewardItemChoice } from "@hype/contracts/item-rewards";
import { itemSearchMatcher, itemSearchText } from "@hype/contracts/item-search";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { InventoryItemModel, mongoose, StoreItemModel } from "@hype/db";

import { cleanItemText } from "../challenges/rules";
import { tradedCopies } from "../inventory/auto-slot-rules";
import { PLAIN_COPY } from "../inventory/upgrade-rules";
import { wornCopyIds } from "../inventory/worn-now";
import {
	askBlockReason,
	flagBlockReason,
	giftBlockReason,
	NOT_FAVOURITE,
	type TradableDef,
} from "../market/tradable";
import { ItemRewardError } from "./errors";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/**
 * An old stack (one row, quantity above 1) gives one unit per pass of the
 * hold, so a stack counts for at most this many copies.
 */
export const STACK_UNITS_MAX = 20;

const LIST_MAX = 100;

/**
 * Why an item cannot be offered, or null. The gift rules, the item's trade
 * switch (the pot holds the copy like a stake, #530), pets, of which the
 * author could not say which one, and the items that only
 * stand for credits, gems or XP in a reward (type "Display").
 */
const blockReason = (def: TradableDef): string | null =>
	def.type === "Display"
		? "Credits, gems and XP are not items."
		: (giftBlockReason(def) ??
			flagBlockReason(def, "trade") ??
			askBlockReason(def));

const oid = (id: Id | string) => new mongoose.Types.ObjectId(String(id));

/** The copies of `userId` that may be offered; `worn`: the equipped ones. */
export const offerableCopies = (
	userId: Id | string,
	worn: ReadonlySet<string>
) => ({
	...NOT_FAVOURITE,
	_id: { $nin: [...worn].map(oid) },
	pet: null,
	// A row without a quantity is one copy; an empty stack is none.
	quantity: { $not: { $lt: 1 } },
	shiny: { $ne: true },
	unusual: null,
	userId: oid(userId),
	weapon: null,
	wrap: null,
});

/**
 * The copies of `userId` a reward may take: of the ones that may be offered,
 * those with nothing of their own, in no open trade and not on hold. An old
 * stack is one of them.
 */
export async function rewardCopies(
	userId: Id | string,
	itemIds?: readonly (Id | string)[],
	session?: Session
) {
	const worn = await wornCopyIds(userId, itemIds, session);
	const traded = await tradedCopies(userId, session ?? null);
	return {
		...PLAIN_COPY,
		...offerableCopies(userId, new Set([...worn, ...traded])),
		heldUntil: { $not: { $gt: new Date() } },
	};
}

/** How many copies of each item `userId` can offer, by item id. */
export async function offerableCounts(
	userId: Id | string,
	itemIds?: readonly (Id | string)[],
	session?: Session
): Promise<Map<string, number>> {
	const copies = await rewardCopies(userId, itemIds, session);
	const rows = await InventoryItemModel.aggregate<{ _id: Id; n: number }>([
		{
			$match: {
				...copies,
				...(itemIds ? { itemId: { $in: itemIds.map(oid) } } : {}),
			},
		},
		{
			$group: {
				_id: "$itemId",
				n: { $sum: { $min: [{ $ifNull: ["$quantity", 1] }, STACK_UNITS_MAX] } },
			},
		},
	]).session(session ?? null);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}

/** The items `userId` can offer, by name; `q` narrows them. */
export async function searchOwnItems(
	userId: Id | string,
	q = ""
): Promise<RewardItemChoice[]> {
	const counts = await offerableCounts(userId);
	if (counts.size === 0) {
		return [];
	}
	const defs = await StoreItemModel.find(
		{ _id: { $in: [...counts.keys()] } },
		{
			function: 1,
			image: 1,
			isGiftable: 1,
			isTradable: 1,
			legacyId: 1,
			name: 1,
			quality: 1,
			type: 1,
		}
	).lean();
	const found = itemSearchMatcher(q);
	return defs
		.filter((def) => blockReason(def) === null)
		.map((def) => ({
			available: counts.get(String(def._id)) ?? 0,
			id: String(def._id),
			image: def.image ?? "",
			legacyItemId: typeof def.legacyId === "number" ? def.legacyId : null,
			name: cleanItemText(def.name),
			quality: def.quality ?? "",
			type: def.type ?? "",
		}))
		.filter((item) =>
			found(itemSearchText(item, item.type, itemTypeName(item.type)))
		)
		.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
		.slice(0, LIST_MAX);
}

/** Refuse items that may not be given away; returns their names by id. */
export async function assertGivable(
	itemIds: readonly string[]
): Promise<Map<string, string>> {
	const defs = await StoreItemModel.find(
		{ _id: { $in: [...itemIds] } },
		{ function: 1, isGiftable: 1, isTradable: 1, name: 1, type: 1 }
	).lean();
	const byId = new Map(defs.map((def) => [String(def._id), def]));
	const names = new Map<string, string>();
	for (const id of itemIds) {
		const def = byId.get(id);
		if (!def) {
			throw new ItemRewardError(
				404,
				"REWARD_ITEM_NOT_FOUND",
				"One of the reward items does not exist."
			);
		}
		const name = cleanItemText(def.name);
		const blocked = blockReason(def);
		if (blocked) {
			throw new ItemRewardError(
				409,
				"REWARD_ITEM_NOT_TRADABLE",
				`${name} cannot be a reward. ${blocked}`
			);
		}
		names.set(id, name);
	}
	return names;
}
