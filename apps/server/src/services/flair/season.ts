// Season flair: items that are not sold (`season` on the catalogue entry,
// `@hype/contracts/flair-catalog`). A season item is a contract reward: the
// owner asked for season rewards to be earned through the season's contracts,
// never given away.
//
// The rule is season data, not code: `season.contracts` contracts tagged with
// `season.id` (Contract.season), turned in between `season.from` and
// `season.until`. The only writer of a season unlock is
// grantSeasonContractRewards, called by the contract turn-in game event
// (services/game/challenges-contracts/contracts.ts applyTurnIn) inside its
// transaction. No request path (GET /api/flair/mine, equip) writes one; GET
// /mine only reads the progress.

import type { FlairSeasonProgress } from "@hype/contracts/flair";
import type { FlairItem, FlairSeason } from "@hype/contracts/flair-catalog";
import { SEASON_FLAIR, seasonOpen } from "@hype/contracts/flair-catalog";
import type { mongoose } from "@hype/db";
import {
	ContractModel,
	ContractRunModel,
	FlairUnlockModel,
	ProfileModel,
} from "@hype/db";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** Season items whose season is open at `now`. */
export const openSeasonFlair = (now: Date): FlairItem[] =>
	SEASON_FLAIR.filter((item) => seasonOpen(item, now.getTime()));

/**
 * How many contracts of `season` the player turned in during the season.
 * Counts rewarded runs only (a turn-in sets status "rewarded" and
 * `rewardedAt`), so an accepted or abandoned run never counts.
 */
export async function seasonContractsDone(
	userId: Id,
	season: FlairSeason,
	session?: Session
): Promise<number> {
	const contracts = await ContractModel.find(
		{ season: season.id },
		{ _id: 1 },
		{ session }
	).lean<{ _id: Id }[]>();
	if (contracts.length === 0) {
		return 0;
	}
	return ContractRunModel.countDocuments(
		{
			contractId: { $in: contracts.map((c) => c._id) },
			rewardedAt: { $gte: new Date(season.from), $lt: new Date(season.until) },
			status: "rewarded",
			userId,
		},
		{ session }
	);
}

/**
 * Called by the contract turn-in, after the run is marked rewarded, in the
 * same transaction. When the contract belongs to a season that is open at
 * `at` and the player has now turned in enough of its contracts, write the
 * season's items to the player. Upsert on the unique (steamId, itemId) index,
 * so an item is given once however often this runs. Returns the ids given now.
 */
export async function grantSeasonContractRewards(input: {
	at: Date;
	contractId: Id;
	session?: Session;
	steamId: string;
	userId: Id;
}): Promise<string[]> {
	const { at, contractId, session, steamId, userId } = input;
	if (!steamId) {
		return [];
	}
	const contract = await ContractModel.findById(
		contractId,
		{ season: 1 },
		{ session }
	).lean<{ season?: string | null }>();
	const seasonId = contract?.season;
	if (!seasonId) {
		return [];
	}
	// Two turn-ins of one player at the same moment each see only their own
	// run, so both could count one short. This write to the player's profile
	// makes them conflict: the later transaction runs again and counts both.
	await ProfileModel.updateOne(
		{ userId },
		{ $inc: { seasonTurnIns: 1 } },
		{ session }
	);
	const given: string[] = [];
	for (const item of openSeasonFlair(at)) {
		const { season } = item;
		if (season?.id !== seasonId) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one season item at a time, inside the turn-in transaction
		const done = await seasonContractsDone(userId, season, session);
		if (done < season.contracts) {
			continue;
		}
		const result = await FlairUnlockModel.updateOne(
			{ itemId: item.id, steamId },
			{ $setOnInsert: { createdAt: at, source: "contract" } },
			{ session, upsert: true }
		);
		if (result.upsertedCount > 0) {
			given.push(item.id);
		}
	}
	return given;
}

/**
 * Progress toward each season item whose season is open at `now`, for the
 * locked tile and the contracts page. Read only.
 */
export async function seasonProgress(
	userId: Id | null | undefined,
	now: Date = new Date()
): Promise<FlairSeasonProgress[]> {
	const items = openSeasonFlair(now);
	return await Promise.all(
		items.map(async (item) => {
			const season = item.season as FlairSeason;
			const [done, open] = await Promise.all([
				userId ? seasonContractsDone(userId, season) : 0,
				ContractModel.exists({ enabled: true, season: season.id }),
			]);
			return {
				done: Math.min(done, season.contracts),
				itemId: item.id,
				need: season.contracts,
				open: open !== null,
			};
		})
	);
}
