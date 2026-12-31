// Arcade leaderboard (legacy casino.php): the players with the most arcade
// wins, with their coinflip, jackpot, break-the-safe and lottery records.
//
// The wins are counted over every finished round and only then given their
// profiles. The top players by XP with their arcade records, as before #5122,
// left out most winners and put players without a win on top.
import type { CasinoRow } from "@hype/contracts/stats";
import {
	CoinflipModel,
	JackpotModel,
	LotteryModel,
	mongoose,
	ProfileModel,
	SafeModel,
} from "@hype/db";

import {
	addNameTags,
	assignRanks,
	PLAYER_PROJECTION,
	type ProfileLean,
	playerRef,
} from "./player-ref";
import { GLOBAL_SCOPE, inScope, type Scope } from "./scope";
import { countByUserField } from "./sources";

/**
 * Rounds with a winner. A lower bound and not `$ne: null`, so the read is one
 * range of the `winnerId` index without the rounds nobody won.
 */
export const WON = { $gte: new mongoose.Types.ObjectId("0".repeat(24)) };

/** Winners whose profiles one read asks for. */
export const WINNER_CHUNK = 200;

/** A player's arcade record; `wins` is all of their wins added up. */
interface ArcadeRecord {
	coinflipLosses: number;
	coinflipWins: number;
	jackpotWins: number;
	lotteriesWon: number;
	profile: ProfileLean;
	safesOpened: number;
	wins: number;
}

/** Finished coinflips each user took part in (host or participant). */
export async function coinflipsPlayed(
	ids: mongoose.Types.ObjectId[]
): Promise<Map<string, number>> {
	const rows = await CoinflipModel.aggregate<{ _id: unknown; n: number }>([
		// Only finished flips can be lost (legacy also counted open ones).
		{
			$match: {
				$or: [{ hostId: { $in: ids } }, { participantId: { $in: ids } }],
				ended: true,
			},
		},
		{ $project: { u: ["$hostId", "$participantId"] } },
		{ $unwind: "$u" },
		{ $match: { u: { $in: ids } } },
		{ $group: { _id: "$u", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}

/** The first `limit` of `ranked` with a profile in `scope`, in that order. */
async function profilesInScope(
	ranked: readonly string[],
	limit: number,
	scope: Scope
): Promise<ProfileLean[]> {
	const found: ProfileLean[] = [];
	for (
		let start = 0;
		start < ranked.length && found.length < limit;
		start += WINNER_CHUNK
	) {
		const ids = ranked.slice(start, start + WINNER_CHUNK);
		// biome-ignore lint/performance/noAwaitInLoops: the next read is needed only when this one had too few
		const profiles = await ProfileModel.find({
			userId: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) },
		})
			.select({ ...PLAYER_PROJECTION, country: 1, score: 1 })
			.lean<ProfileLean[]>();
		const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
		for (const id of ids) {
			const profile = byUser.get(id);
			if (profile && inScope(scope, profile.country)) {
				found.push(profile);
			}
		}
	}
	return found.slice(0, limit);
}

/**
 * The `limit` players with the most arcade wins (coinflips, Super Jackpot
 * rounds, safes and lotteries together), then the older account, of everyone
 * or of a region or country `scope`.
 */
export async function topArcadeRecords(
	limit: number,
	scope: Scope = GLOBAL_SCOPE
): Promise<ArcadeRecord[]> {
	const [coinflips, jackpots, safes, lotteries] = await Promise.all([
		countByUserField(CoinflipModel, "winnerId", null, {
			ended: true,
			winnerId: WON,
		}),
		countByUserField(JackpotModel, "winnerId", null, {
			ended: true,
			winnerId: WON,
		}),
		countByUserField(SafeModel, "winnerId", null, {
			status: "unlocked",
			winnerId: WON,
		}),
		countByUserField(LotteryModel, "winnerId", null, {
			status: "drawn",
			winnerId: WON,
		}),
	]);
	const wins = new Map<string, number>();
	for (const counts of [coinflips, jackpots, safes, lotteries]) {
		for (const [id, n] of counts) {
			wins.set(id, (wins.get(id) ?? 0) + n);
		}
	}
	const ranked = [...wins]
		.sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
		.map(([id]) => id);
	const profiles = await profilesInScope(ranked, limit, scope);
	const played = await coinflipsPlayed(profiles.map((p) => p.userId));
	return profiles.map((profile) => {
		const id = String(profile.userId);
		const coinflipWins = coinflips.get(id) ?? 0;
		return {
			coinflipLosses: Math.max(0, (played.get(id) ?? 0) - coinflipWins),
			coinflipWins,
			jackpotWins: jackpots.get(id) ?? 0,
			lotteriesWon: lotteries.get(id) ?? 0,
			profile,
			safesOpened: safes.get(id) ?? 0,
			wins: wins.get(id) ?? 0,
		};
	});
}

/** The top `limit` players by arcade wins as rows of the leaderboard. */
export async function casinoLeaderboard(
	limit = 25,
	scope: Scope = GLOBAL_SCOPE
): Promise<CasinoRow[]> {
	const cards: Parameters<typeof addNameTags>[0] = [];
	const rows = (await topArcadeRecords(limit, scope)).map(
		({ profile, ...record }): CasinoRow => {
			const player = playerRef(profile);
			cards.push({ player, profile });
			return { ...record, player, rank: 0 };
		}
	);
	await addNameTags(cards);
	return assignRanks(rows);
}
