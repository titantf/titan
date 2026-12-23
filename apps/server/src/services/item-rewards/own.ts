// The items a player can offer as a reward (#1496): plain copies from their
// own inventory of an item that may be given away. The gift rules decide
// (`giftBlockReason`): medals, Flair and stand-ins for currency are out.
// Equipped and favourited copies stay with the player, and so does a copy
// that is one of a kind (wrapped, an unusual effect, a kept weapon): the
// author picks an item, not a copy, so it could not be told apart.
import type { RewardItemChoice } from "@hype/contracts/item-rewards";
import { InventoryItemModel, mongoose, StoreItemModel } from "@hype/db";

import { cleanItemText } from "../challenges/rules";
import {
	giftBlockReason,
	PLAIN_COPY_FILTER,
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
const SPACES = /\s+/;

/**
 * Why an item cannot be offered, or null. The gift rules, and the items that
 * only stand for credits, gems or XP in a reward (type "Display").
 */
const blockReason = (def: TradableDef): string | null =>
	def.type === "Display"
		? "Credits, gems and XP are not items."
		: giftBlockReason(def);

const oid = (id: Id | string) => new mongoose.Types.ObjectId(String(id));

/** The copies of `userId` that may be offered. */
export const offerableCopies = (userId: Id | string) => ({
	...PLAIN_COPY_FILTER,
	// A row without a quantity is one copy; an empty stack is none.
	quantity: { $not: { $lt: 1 } },
	unusual: null,
	userId: oid(userId),
	weapon: null,
	wrap: null,
});

/** How many copies of each item `userId` can offer, by item id. */
export async function offerableCounts(
	userId: Id | string,
	itemIds?: readonly (Id | string)[],
	session?: Session
): Promise<Map<string, number>> {
	const rows = await InventoryItemModel.aggregate<{ _id: Id; n: number }>([
		{
			$match: {
				...offerableCopies(userId),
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
		{ function: 1, image: 1, legacyId: 1, name: 1, quality: 1, type: 1 }
	).lean();
	const words = q.toLowerCase().split(SPACES).filter(Boolean);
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
		.filter((item) => {
			const text = `${item.quality} ${item.name} ${item.type}`.toLowerCase();
			return words.every((word) => text.includes(word));
		})
		.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
		.slice(0, LIST_MAX);
}

/** Refuse items that may not be given away; returns their names by id. */
export async function assertGivable(
	itemIds: readonly string[]
): Promise<Map<string, string>> {
	const defs = await StoreItemModel.find(
		{ _id: { $in: [...itemIds] } },
		{ function: 1, name: 1, type: 1 }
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
