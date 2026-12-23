// Season flair: items that are not sold (`season` on the catalogue entry,
// `@hype/contracts/flair-catalog`). A season item is a contract reward: the
// owner asked for season rewards to be earned through the season's contracts,
// never given away.
//
// The rule is season data, not code: `season.contracts` contracts tagged with
// `season.id` (Contract.season), turned in between `season.from` and
// `season.until`. Two writers of a season unlock, both by that count:
// grantSeasonContractRewards, called by the contract turn-in game event
// (services/game/challenges-contracts/contracts.ts applyTurnIn) inside its
// transaction, and giveMissedSeasonRewards, a job for players who got there
// without it. No request path (GET /api/flair/mine, equip) writes one; GET
// /mine only reads the progress. The unlock then becomes a copy in the
// player's inventory, once (../inventory/site-unlocks.ts, #1506).

import type { FlairSeasonProgress } from "@hype/contracts/flair";
import {
	type FlairItem,
	type FlairSeason,
	SEASON_FLAIR,
	seasonOpen,
} from "@hype/contracts/flair-catalog";
import {
	ContractModel,
	ContractRunModel,
	FlairUnlockModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";

import { itemiseEarnedFlair } from "../inventory/site-unlocks";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** Season items whose season is open at `now`. */
export const openSeasonFlair = (now: Date): FlairItem[] =>
	SEASON_FLAIR.filter((item) => seasonOpen(item, now.getTime()));

const contractsOf = (season: FlairSeason, session?: Session) =>
	ContractModel.find({ season: season.id }, { _id: 1 }, { session }).lean<
		{ _id: Id }[]
	>();

/**
 * Turned in during the season. Counts rewarded runs only (a turn-in sets
 * status "rewarded" and `rewardedAt`), so an accepted or abandoned run never
 * counts.
 */
const turnedIn = (contracts: readonly { _id: Id }[], season: FlairSeason) => ({
	contractId: { $in: contracts.map((c) => c._id) },
	rewardedAt: { $gte: new Date(season.from), $lt: new Date(season.until) },
	status: "rewarded" as const,
});

/** How many contracts of `season` the player turned in during the season. */
export async function seasonContractsDone(
	userId: Id,
	season: FlairSeason,
	session?: Session
): Promise<number> {
	const contracts = await contractsOf(season, session);
	if (contracts.length === 0) {
		return 0;
	}
	return ContractRunModel.countDocuments(
		{ ...turnedIn(contracts, season), userId },
		{ session }
	);
}

/**
 * Called by the contract turn-in, after the run is marked rewarded, in the
 * same transaction. When the contract belongs to a season that is open at
 * `at` and the player has now turned in enough of its contracts, write the
 * season's items to the player and put them in their inventory. Upsert on the
 * unique (steamId, itemId) index, so an item is given once however often this
 * runs. Returns the ids given now.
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
			await itemiseEarnedFlair({ steamId, userId }, item.id, session);
			given.push(item.id);
		}
	}
	return given;
}

/** Unlock `item` for players with enough turn-ins and no unlock; how many. */
async function giveMissed(item: FlairItem, now: Date): Promise<number> {
	const { season } = item;
	const contracts = season ? await contractsOf(season) : [];
	if (!season || contracts.length === 0) {
		return 0;
	}
	const done = await ContractRunModel.aggregate<{ _id: Id }>([
		{ $match: { ...turnedIn(contracts, season), userId: { $ne: null } } },
		{ $group: { _id: "$userId", runs: { $sum: 1 } } },
		{ $match: { runs: { $gte: season.contracts } } },
	]);
	const profiles = await ProfileModel.find(
		{ userId: { $in: done.map((row) => row._id) } },
		{ steamId: 1 }
	).lean<{ steamId?: string }[]>();
	const steamIds = profiles.flatMap((p) => (p.steamId ? [p.steamId] : []));
	const rows = await FlairUnlockModel.find(
		{ itemId: item.id, steamId: { $in: steamIds } },
		{ steamId: 1 }
	).lean<{ steamId: string }[]>();
	const have = new Set(rows.map((row) => row.steamId));
	const results = await Promise.all(
		steamIds
			.filter((steamId) => !have.has(steamId))
			.map((steamId) =>
				FlairUnlockModel.updateOne(
					{ itemId: item.id, steamId },
					{ $setOnInsert: { createdAt: now, source: "contract" } },
					{ upsert: true }
				)
			)
	);
	return results.filter((result) => result.upsertedCount > 0).length;
}

/**
 * Season items for players who turned in enough of the season's contracts
 * but have no unlock, for example because a contract joined its season after
 * they did it. The same upsert, so nobody gets an item twice. Returns how
 * many unlocks were written; the caller turns them into inventory items.
 */
export async function giveMissedSeasonRewards(
	now: Date = new Date()
): Promise<number> {
	const given = await Promise.all(
		SEASON_FLAIR.map((item) => giveMissed(item, now))
	);
	return given.reduce((sum, count) => sum + count, 0);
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
