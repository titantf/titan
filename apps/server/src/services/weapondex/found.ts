// The weapons of the Weapondex a player has had (#4586), read from the item
// history. A long history is read in full once a day at most (#5178): it took
// 120 to 180 ms at each look for a player with 33,000 entries.
//
// The history is append-only (packages/db item-history.ts refuses every update
// and delete), and a weapon that was found stays found. So what a long history
// says is kept, and each look adds the weapons of the entries since then. An
// entry can also come in late, with an earlier time: counting the entries up to
// the kept moment shows that, reads the index only, and all is read again.
import { ItemHistoryModel, type mongoose, StoreItemModel } from "@hype/db";
import { KEPT_WEAPON_ITEM_TYPE } from "@hype/game-contract";

import { type FindEntry, petFinds } from "../inventory/pets/finds";
import { cardWeapon } from "./weapons";

type ObjectId = mongoose.Types.ObjectId;

/** The cards found, of the whole history or of the copies with an entry `since` then. */
type Read = (userId: ObjectId, since?: Date) => Promise<number[]>;

/** Shorter histories are read each time: that is quick, and nothing is kept. */
const LONG_FROM = 2000;
/** The players who looked last. */
const PLAYERS_KEPT = 200;
/** New entries are read from this long before the full read: a younger one can still be on its way. */
const OVERLAP_MS = 10 * 60 * 1000;
/** Then the entries since the full read are many, and it is due again. */
const KEPT_MS = 24 * 60 * 60 * 1000;

/** The card of each item with a weapon among `itemIds`. */
async function cardsOfItems(
	itemIds: readonly ObjectId[]
): Promise<Map<string, number>> {
	const items = await StoreItemModel.find(
		{
			_id: { $in: itemIds },
			type: KEPT_WEAPON_ITEM_TYPE,
			weaponKey: { $type: "string" },
		},
		{ weaponKey: 1 }
	).lean();
	return new Map(
		items.flatMap(({ _id, weaponKey }) => {
			// "<source>:<TF2's number>:…" (kept-weapon-def.ts).
			const card = cardWeapon(Number(weaponKey?.split(":")[1]))?.id;
			return card === undefined ? [] : [[String(_id), card] as const];
		})
	);
}

/**
 * The cards of every weapon that was theirs at some time, sold or not. As in
 * the pet book, one in a present from somebody else does not count until it is
 * open: the page would tell what is in it.
 */
export const readFoundCards: Read = async (userId, since) => {
	const theirs = {
		userIds: userId,
		...(since && { at: { $gte: since } }),
	};
	const itemIds = await ItemHistoryModel.distinct("itemId", theirs);
	const cards = await cardsOfItems(itemIds);
	if (cards.size === 0) {
		return [];
	}
	const weapons = itemIds.filter((id) => cards.has(String(id)));
	const serials = await ItemHistoryModel.distinct("serial", {
		itemId: { $in: weapons },
		...theirs,
	});
	// All entries of these copies: an older one can say who wrapped it.
	const entries = await ItemHistoryModel.find(
		{ serial: { $in: serials } },
		{ _id: 0, at: 1, event: 1, holderId: 1, itemId: 1, serial: 1 }
	)
		.sort({ seq: 1, serial: 1 })
		.lean<FindEntry[]>();
	return petFinds(entries).flatMap(({ itemId, userId: finder }) => {
		const card = cards.get(itemId);
		return finder === String(userId) && card !== undefined ? [card] : [];
	});
};

interface Kept {
	/** Entries from this moment on are read at each look. */
	before: Date;
	cards: Promise<number[]>;
	/** How many entries the player had before that moment. */
	entries: Promise<number>;
}

const countBefore = (userId: ObjectId, before: Date) =>
	ItemHistoryModel.countDocuments({
		at: { $lt: before },
		userIds: userId,
	}).exec();

const inOrder = (cards: number[]) => [...new Set(cards)].sort((a, b) => a - b);

/** `read`, without going through all of a long history at each look. */
export function keepFoundCards(read: Read, longFrom = LONG_FROM) {
	const kept = new Map<string, Kept>();

	const start = (userId: ObjectId, key: string): Kept => {
		const before = new Date(Date.now() - OVERLAP_MS);
		// Counted before the read: one that comes in between shows at the next look.
		const entries = countBefore(userId, before);
		const cards = entries.then(() => read(userId));
		const fresh = { before, cards, entries };
		cards.catch(() => {
			if (kept.get(key) === fresh) {
				kept.delete(key);
			}
		});
		return fresh;
	};

	const isCurrent = async (userId: ObjectId, { before, entries }: Kept) => {
		if (Date.now() - before.getTime() > KEPT_MS) {
			return false;
		}
		const [then, now] = await Promise.all([
			entries,
			countBefore(userId, before),
		]);
		return then === now;
	};

	return async (userId: ObjectId): Promise<number[]> => {
		const key = String(userId);
		const known = kept.get(key);
		if (!known) {
			const all = await ItemHistoryModel.countDocuments({ userIds: userId });
			if (all < longFrom) {
				return inOrder(await read(userId));
			}
		}
		const current = known && (await isCurrent(userId, known));
		// Somebody else who looked at the same time may have started again already.
		const latest = kept.get(key);
		const now =
			latest && (current || latest !== known) ? latest : start(userId, key);
		// Last in the map: looked last.
		kept.delete(key);
		kept.set(key, now);
		const [oldest] = kept.keys();
		if (kept.size > PLAYERS_KEPT && oldest) {
			kept.delete(oldest);
		}
		const cards = await Promise.all([now.cards, read(userId, now.before)]);
		return inOrder(cards.flat());
	};
}

export const foundCards = keepFoundCards(readFoundCards);
