// Casino leaderboard (casino.php): the top players by score with their
// coinflip, jackpot, break-the-safe and lottery records.
import type { CasinoRow } from "@hype/contracts/stats";
import type { mongoose } from "@hype/db";
import { CoinflipModel, JackpotModel, LotteryModel, SafeModel } from "@hype/db";

import {
	addNameTags,
	assignRanks,
	playerRef,
	topProfilesByScore,
} from "./player-ref";
import type { Scope } from "./scope";
import { GLOBAL_SCOPE, scopeFilter } from "./scope";
import { countByUserField } from "./sources";

/** Finished coinflips each user took part in (host or participant). */
async function coinflipsPlayed(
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

/** Casino records of the top `limit` players by score, of everyone or of a region or country `scope`. */
export async function casinoLeaderboard(
	limit = 25,
	scope: Scope = GLOBAL_SCOPE
): Promise<CasinoRow[]> {
	const profiles = await topProfilesByScore(limit, {}, scopeFilter(scope));
	const ids = profiles.map((p) => p.userId);
	const [wins, played, jackpots, safes, lotteries] = await Promise.all([
		countByUserField(CoinflipModel, "winnerId", ids, { ended: true }),
		coinflipsPlayed(ids),
		countByUserField(JackpotModel, "winnerId", ids),
		countByUserField(SafeModel, "winnerId", ids),
		countByUserField(LotteryModel, "winnerId", ids),
	]);
	const rows = profiles.map((p): CasinoRow => {
		const id = p.userId.toHexString();
		const w = wins.get(id) ?? 0;
		return {
			coinflipLosses: Math.max(0, (played.get(id) ?? 0) - w),
			coinflipWins: w,
			jackpotWins: jackpots.get(id) ?? 0,
			lotteriesWon: lotteries.get(id) ?? 0,
			player: playerRef(p),
			rank: 0,
			safesOpened: safes.get(id) ?? 0,
		};
	});
	await addNameTags(
		rows.map((r, i) => ({ player: r.player, profile: profiles[i] }))
	);
	// Legacy DataTable default order: Coinflip Wins desc.
	rows.sort((a, b) => (b.coinflipWins ?? 0) - (a.coinflipWins ?? 0));
	return assignRanks(rows);
}
