// Auto craft (#1223): one request crafts as many sets of a trading-card
// series as the player's cards allow, at most CRAFT_BATCH_MAX, in one
// transaction. Every set is a normal craft (chests.ts craftSet: one copy of
// each card used up, one supply crate of the set's size); an error
// rolls the whole batch back, so no card is used and nothing is granted.
import { crateSize } from "@hype/contracts/card-crate";
import {
	CRAFT_BATCH_MAX,
	type CraftBatchItem,
	type CraftBatchResult,
	type CraftReward,
} from "@hype/contracts/inventory";
import { InventoryItemModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	batchCount,
	batchTake,
	eachInOrder,
	tally,
} from "../core/batch-action";
import { toItemDefView } from "./catalog";
import { cardSeries, consumeSet, seriesCards, shareSet } from "./chests";
import { InventoryError } from "./errors";
import type { ClientSession, Owner, StoreItemDoc } from "./items";
import { pruneLoadout } from "./loadout";
import { plainItem } from "./plain-item";
import { craftedBefore } from "./repeat-sets";
import { openSupplyCrate } from "./supply-crate";
import { NOT_WRAPPED } from "./wrapped";

/**
 * Whole sets `counts` (copies owned per card) make: the fewest copies of any
 * card of the set; 0 when a card is missing.
 */
export function setsPossible(
	cards: readonly { _id: unknown }[],
	counts: ReadonlyMap<string, number>
): number {
	if (cards.length === 0) {
		return 0;
	}
	return Math.min(...cards.map((card) => counts.get(String(card._id)) ?? 0));
}

/**
 * Copies the owner holds of each card (what a craft can use up). A craft takes
 * one unit of an old stack (#5051), so every unit is a copy.
 */
export async function cardCounts(
	owner: Pick<Owner, "userId">,
	cards: readonly Pick<StoreItemDoc, "_id">[],
	session: ClientSession | null
): Promise<Map<string, number>> {
	const userId =
		typeof owner.userId === "string"
			? new mongoose.Types.ObjectId(owner.userId)
			: owner.userId;
	const rows = await InventoryItemModel.aggregate<{ _id: unknown; n: number }>([
		// Wrapped presents (#1351) are not counted toward a set.
		{
			$match: {
				itemId: { $in: cards.map((c) => c._id) },
				userId,
				...NOT_WRAPPED,
			},
		},
		{
			$group: { _id: "$itemId", n: { $sum: { $ifNull: ["$quantity", 1] } } },
		},
	]).session(session);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}

/**
 * The supply crates' rewards added up by item, the rarest roll slot first. One
 * copy keeps its own fields (level, serial...); several are the item alone.
 */
export function addUpRewards(
	crates: readonly CraftReward[][]
): CraftBatchItem[] {
	const rows = crates
		.flat()
		.toSorted((a, b) => b.slot - a.slot)
		.map(({ item, quantity }) => ({ item, quantity }));
	return tally(
		rows,
		(r) => r.item.itemId,
		(r) => r.quantity
	).map(({ quantity, row }) => ({
		item: quantity > 1 ? plainItem(row.item) : row.item,
		quantity,
	}));
}

/** Rewards one transaction grants at most: big sets make a smaller batch. */
const BATCH_REWARDS = 200;

/** Sets of `cards` cards one auto craft makes at most. */
export const batchCap = (cards: number): number =>
	Math.max(
		1,
		Math.min(CRAFT_BATCH_MAX, Math.floor(BATCH_REWARDS / crateSize(cards)))
	);

function craftMessage(
	title: string,
	cards: number,
	crafted: number,
	left: number
): string {
	const sets = crafted === 1 ? "1 set" : `${crafted} sets`;
	const crates = crafted === 1 ? "1 supply crate" : `${crafted} supply crates`;
	const made = `Crafted ${sets} of ${title} into ${crates} with ${crateSize(cards)} rewards${crafted === 1 ? "" : " each"}.`;
	if (left <= 0) {
		return made;
	}
	return `${made} Your cards make ${left} more; press Auto craft again.`;
}

/**
 * Craft `count` sets of a series (all the cards allow when omitted), at most
 * batchCap, each with the single craft's rules (see the top of this
 * file). INCOMPLETE_SET when the cards do not make one set.
 */
export async function craftBatch(
	owner: Owner,
	seriesId: number,
	count?: number
): Promise<CraftBatchResult> {
	const series = cardSeries(seriesId);
	const requested =
		count === undefined
			? CRAFT_BATCH_MAX
			: batchCount(
					count,
					CRAFT_BATCH_MAX,
					() =>
						new InventoryError(
							400,
							"INVALID_BATCH",
							`Auto craft makes 1 to ${CRAFT_BATCH_MAX} sets at once.`
						)
				);
	return await withTransaction(async (session) => {
		const cards = await seriesCards(series, session);
		const possible = setsPossible(
			cards,
			await cardCounts(owner, cards, session)
		);
		if (possible < 1) {
			throw new InventoryError(
				400,
				"INCOMPLETE_SET",
				"You do not have every card of this set."
			);
		}
		const cap = batchCap(cards.length);
		const { take } = batchTake(Math.min(requested, cap), {
			available: possible,
		});
		const sets = Array.from({ length: take }, (_, i) => i);
		const before = await craftedBefore(owner, series.id, session);
		const crates = await eachInOrder(sets, async (_, at) => {
			const heldUntil = await consumeSet(owner, cards, session);
			return await openSupplyCrate(owner, cards.length, session, {
				heldUntil,
				noResale: before + at > 0,
			});
		});
		await pruneLoadout(owner.userId, {
			itemIds: cards.map((card) => card._id),
			session,
		});
		await shareSet(owner, series, cards, session);
		const left = possible - take;
		return {
			crafted: take,
			made: addUpRewards(crates),
			message: craftMessage(series.title, cards.length, take, left),
			possible,
			requested,
			seriesId: series.id,
			stop: left > 0 && take === cap ? "cap" : null,
			title: series.title,
			used: cards.map((card) => ({
				item: toItemDefView(card),
				quantity: take,
			})),
		};
	});
}
