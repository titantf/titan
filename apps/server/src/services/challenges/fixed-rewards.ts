// What a campaign contract pack pays a player who unlocked it with gems
// (titantf/titan#1770). A paid unlock never leads to a random item: every chest
// or other random item among the pack's rewards is paid as a fixed number of
// gems. A player who has the pack without such an unlock (from before it had a
// price, or with an event code) keeps the rewards it always had. The Campaign
// page shows each player the rewards they would get, before they pay.
import { type mongoose, StoreItemModel, UserChallengeModel } from "@hype/db";

import {
	givesRandomItem,
	RANDOM_ITEM_FUNCTION,
} from "../commerce/random-items";
import { type GemGate, needsGems } from "./rules";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** The "Gems" reward: its quantity is the number of gems. */
const GEMS_ITEM = 2303;

/**
 * Gems for one random item, by its rarity: about the shop price of a middling
 * item of that rarity, at 30 cents of credits per gem (the Supply Store's
 * rate). A rarer or unknown one counts as Legendary.
 */
export const GEMS_FOR_RANDOM_ITEM = {
	Common: 90,
	Epic: 330,
	Legendary: 1650,
	Rare: 130,
	Uncommon: 120,
} as const;

const gemsFor = (quality: string | null | undefined): number =>
	new Map<string, number>(Object.entries(GEMS_FOR_RANDOM_ITEM)).get(
		quality ?? ""
	) ?? GEMS_FOR_RANDOM_ITEM.Legendary;

interface Row {
	itemId: Id;
	quantity: number;
}

/**
 * The reward rows with each random item swapped for gems. The gems of one
 * challenge or pack (`groupOf`) are one row, together with the gems it paid.
 */
export async function fixRandomRewards<R extends Row>(
	rows: readonly R[],
	groupOf: (row: R) => string,
	session: Session | null = null
): Promise<R[]> {
	const items = await StoreItemModel.find(
		{
			$or: [
				{
					_id: { $in: rows.map((row) => row.itemId) },
					function: RANDOM_ITEM_FUNCTION,
				},
				{ legacyId: GEMS_ITEM },
			],
		},
		{ function: 1, legacyId: 1, quality: 1 },
		{ session }
	).lean();
	const random = new Map(
		items
			.filter((item) => givesRandomItem(item))
			.map((item) => [String(item._id), item])
	);
	if (random.size === 0) {
		return [...rows];
	}
	const gems = items.find((item) => item.legacyId === GEMS_ITEM);
	if (!gems) {
		throw new Error(`Store item ${GEMS_ITEM} (Gems) is missing`);
	}
	const out: R[] = [];
	const gemRows = new Map<string, R>();
	for (const row of rows) {
		const item = random.get(String(row.itemId));
		if (!(item || String(row.itemId) === String(gems._id))) {
			out.push(row);
			continue;
		}
		const group = groupOf(row);
		const amount = item ? gemsFor(item.quality) * row.quantity : row.quantity;
		gemRows.set(group, {
			...row,
			itemId: gems._id,
			quantity: (gemRows.get(group)?.quantity ?? 0) + amount,
		});
	}
	return [...out, ...gemRows.values()];
}

interface PlayerRow {
	fixedRewards?: boolean | null;
	setId: Id;
}

/**
 * Ids of the packs that pay the reader fixed rewards: the ones they unlocked
 * with gems, and the ones they would have to.
 */
export function fixedSetIds(
	sets: readonly (GemGate & { _id: Id })[],
	rows: readonly PlayerRow[],
	now: Date
): ReadonlySet<string> {
	const held = new Set(rows.map((row) => String(row.setId)));
	const paid = new Set(
		rows.filter((row) => row.fixedRewards).map((row) => String(row.setId))
	);
	return new Set(
		sets
			.filter(
				(set) =>
					paid.has(String(set._id)) ||
					(needsGems(set, now) && !held.has(String(set._id)))
			)
			.map((set) => String(set._id))
	);
}

/** `fixedSetIds` for a reader whose rows are not loaded (null: a visitor). */
export async function fixedSetsFor(
	sets: readonly (GemGate & { _id: Id })[],
	userId: string | null,
	now: Date
): Promise<ReadonlySet<string>> {
	const rows = userId
		? await UserChallengeModel.find(
				{ setId: { $in: sets.map((set) => set._id) }, userId },
				{ fixedRewards: 1, setId: 1 }
			).lean()
		: [];
	return fixedSetIds(sets, rows, now);
}
