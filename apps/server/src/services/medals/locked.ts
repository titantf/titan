// Medals as items (#769): a medal stays with the player who earned it. The
// item gateway calls `assertNoMedals` before a copy leaves its owner (a
// trade, a buy order, a market listing, a game stake, a giveaway, a Secret
// Santa parcel), so no path, old or new, can move one. The pickers and
// policy checks (market/tradable.ts) refuse them earlier with the same
// message; this is the floor under all of them. Looks earned in a season
// (#1506) and bounty heads (#52) are items that stay with their player too, by
// the same check.
import {
	BOUNTY_HEAD_LEGACY_ID,
	isBountyHeadType,
} from "@hype/contracts/bounty-head-item";
import { DomainError } from "@hype/contracts/errors";
import { SEASON_FLAIR } from "@hype/contracts/flair-catalog";
import { isMedalItemType } from "@hype/contracts/medal-items";
import { siteItemLegacyId } from "@hype/contracts/site-items";
import { type mongoose, StoreItemModel } from "@hype/db";

import { cached } from "../stats/cache";

type Id = string | mongoose.Types.ObjectId;

export const MEDAL_LOCKED_MESSAGE =
	"Medals stay with the player who earned them: they can't be traded, listed, staked or given.";

/** The error every refused medal move throws (409 MEDAL_LOCKED). */
export const medalLockedError = (): DomainError =>
	new DomainError(409, "MEDAL_LOCKED", MEDAL_LOCKED_MESSAGE);

export const HEAD_LOCKED_MESSAGE =
	"Bounty heads are trophies: they can't be traded, listed, staked or given.";

/** Why an item of this type never leaves its owner; null when it may. */
export function trophyLockedMessage(
	type: string | null | undefined
): string | null {
	if (isMedalItemType(type)) {
		return MEDAL_LOCKED_MESSAGE;
	}
	return isBountyHeadType(type) ? HEAD_LOCKED_MESSAGE : null;
}

const EARNED_LOOK_MESSAGE =
	"Flair you earned or got in a season cannot be listed, traded, staked or given.";

/** Legacy ids of the looks earned in a season. */
const EARNED_LOOKS = SEASON_FLAIR.map(({ id }) =>
	siteItemLegacyId({ id, source: "flair" })
).filter((id) => id !== null);

const EARNED_LOOK_IDS: ReadonlySet<number> = new Set(EARNED_LOOKS);

/** Every store item that stays with its owner, as query conditions. */
const lockedItems = () => [
	{ medalKey: { $type: "string" as const } },
	{ legacyId: { $in: [...EARNED_LOOKS, BOUNTY_HEAD_LEGACY_ID] } },
];

/**
 * True for a store item that never leaves its owner: a medal, a bounty head,
 * or a look earned in a season. What offers items to trade or sell leaves
 * these out.
 */
export const staysWithOwner = (item: {
	/** As the catalogue stores it: a number, a numeric string or nothing. */
	legacyId?: unknown;
	type?: string | null;
}): boolean =>
	trophyLockedMessage(item.type) !== null ||
	EARNED_LOOK_IDS.has(Number(item.legacyId));

/**
 * The store item ids of every medal (about 130 at most), season look and
 * the bounty head, cached a minute: the stake pickers leave them out. A medal
 * made within that minute is still refused by `assertNoMedals` when staked.
 */
export function medalItemIds(): Promise<mongoose.Types.ObjectId[]> {
	return cached("medals:item-ids", 60_000, async () => {
		const rows = await StoreItemModel.find(
			{ $or: lockedItems() },
			{ _id: 1 }
		).lean<{ _id: mongoose.Types.ObjectId }[]>();
		return rows.map((row) => row._id);
	});
}

/**
 * Throw MEDAL_LOCKED when any of the store items `itemIds` is a medal, and
 * NOT_TRADABLE when one is a bounty head or a look earned in a season.
 */
export async function assertNoMedals(
	itemIds: readonly Id[],
	session?: mongoose.ClientSession
): Promise<void> {
	if (itemIds.length === 0) {
		return;
	}
	const hit = await StoreItemModel.findOne(
		{
			$or: lockedItems(),
			_id: { $in: [...itemIds] },
		},
		{ legacyId: 1, medalKey: 1 },
		{ session }
	).lean<{ legacyId?: number | string | null; medalKey?: string | null }>();
	if (hit) {
		if (typeof hit.medalKey === "string") {
			throw medalLockedError();
		}
		throw new DomainError(
			409,
			"NOT_TRADABLE",
			Number(hit.legacyId) === BOUNTY_HEAD_LEGACY_ID
				? HEAD_LOCKED_MESSAGE
				: EARNED_LOOK_MESSAGE
		);
	}
}
