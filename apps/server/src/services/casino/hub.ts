// Arcade hub (legacy casino.php "Casino Leaderboards"): the top 25 players by
// arcade wins with coinflip wins/losses, jackpot wins, safes opened, lotteries
// won. What the hub's cards show live is ../arcade/overview.ts.
import { GiveawayModel } from "@hype/db";

import { BRIEF_STALE_MS, cached } from "../stats/cache";
import { topArcadeRecords } from "../stats/casino-leaderboard";
import { countByUserField } from "../stats/sources";

/** Leaderboard cache TTL (public, identical for every viewer). */
export const LEADERBOARD_TTL_MS = 60_000;

/** The hub's leaderboard (top 25 by arcade wins), uncached. */
export async function computeCasinoLeaderboard(limit = 25) {
	const records = await topArcadeRecords(limit);
	const giveaways = await countByUserField(
		GiveawayModel,
		"winnerId",
		records.map(({ profile }) => profile.userId),
		{ returnedToHost: false, status: "ended" }
	);
	return records.map(({ profile: p, ...record }, i) => {
		const id = String(p.userId);
		return {
			...record,
			giveawaysWon: giveaways.get(id) ?? 0,
			rank: i + 1,
			score: p.score ?? 0,
			user: {
				avatar: p.avatar ?? "",
				country: p.country ?? "",
				id,
				name: p.name ?? "",
				nameColor: p.nameColor ?? "",
				steamId: p.steamId,
			},
		};
	});
}

export type CasinoLeaderboardRow = Awaited<
	ReturnType<typeof computeCasinoLeaderboard>
>[number];

/** The hub's leaderboard, shared by every viewer for LEADERBOARD_TTL_MS. */
export const casinoLeaderboard = (): Promise<CasinoLeaderboardRow[]> =>
	cached(
		"casino:leaderboard",
		LEADERBOARD_TTL_MS,
		() => computeCasinoLeaderboard(),
		BRIEF_STALE_MS
	);
