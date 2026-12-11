// Casino hub (legacy casino.php "Casino Leaderboards"): top 25 players by
// score with coinflip wins/losses, jackpot wins, safes opened, lotteries won —
// plus a snapshot of the live games for the hub cards.
import {
	CoinflipModel,
	GiveawayModel,
	JackpotModel,
	LotteryModel,
	ProfileModel,
	SafeModel,
} from "@hype/db";

import { cached } from "../stats/cache";
import { ensureOpenLottery } from "./lottery";
import { ensureActiveSafe } from "./safe";
import type { ObjectId } from "./types";

/** Leaderboard cache TTL (public, identical for every viewer). */
export const LEADERBOARD_TTL_MS = 60_000;

type CountRows = { _id: ObjectId; n: number }[];

const toCountMap = (rows: CountRows) =>
	new Map(rows.map((r) => [String(r._id), r.n]));

/** `{ field: count }` for the given users (index-backed `$match` first). */
function countByUser(
	model:
		| typeof CoinflipModel
		| typeof GiveawayModel
		| typeof JackpotModel
		| typeof LotteryModel
		| typeof SafeModel,
	match: Record<string, unknown>,
	field: string
): Promise<Map<string, number>> {
	return (
		model.aggregate([
			{ $match: match },
			{ $group: { _id: `$${field}`, n: { $sum: 1 } } },
		]) as unknown as Promise<CountRows>
	).then(toCountMap);
}

/** casino.php leaderboard (top 25 by score), uncached. */
export async function computeCasinoLeaderboard(limit = 25) {
	const profiles = await ProfileModel.find(
		{},
		{
			avatar: 1,
			country: 1,
			name: 1,
			nameColor: 1,
			score: 1,
			steamId: 1,
			userId: 1,
		}
	)
		.sort({ score: -1 })
		.limit(limit)
		.lean();
	const ids = profiles.map((p) => p.userId);
	const [
		coinflipWins,
		coinflipHosted,
		coinflipJoined,
		jackpotWins,
		safeMap,
		lotteryMap,
		giveawayMap,
	] = await Promise.all([
		countByUser(
			CoinflipModel,
			{ ended: true, winnerId: { $in: ids } },
			"winnerId"
		),
		countByUser(CoinflipModel, { ended: true, hostId: { $in: ids } }, "hostId"),
		countByUser(
			CoinflipModel,
			{ ended: true, participantId: { $in: ids } },
			"participantId"
		),
		countByUser(
			JackpotModel,
			{ ended: true, winnerId: { $in: ids } },
			"winnerId"
		),
		countByUser(
			SafeModel,
			{ status: "unlocked", winnerId: { $in: ids } },
			"winnerId"
		),
		countByUser(
			LotteryModel,
			{ status: "drawn", winnerId: { $in: ids } },
			"winnerId"
		),
		countByUser(
			GiveawayModel,
			{ returnedToHost: false, status: "ended", winnerId: { $in: ids } },
			"winnerId"
		),
	]);
	return profiles.map((p, i) => {
		const id = String(p.userId);
		const wins = coinflipWins.get(id) ?? 0;
		const total = (coinflipHosted.get(id) ?? 0) + (coinflipJoined.get(id) ?? 0);
		return {
			coinflipLosses: Math.max(0, total - wins),
			coinflipWins: wins,
			giveawaysWon: giveawayMap.get(id) ?? 0,
			jackpotWins: jackpotWins.get(id) ?? 0,
			lotteriesWon: lotteryMap.get(id) ?? 0,
			rank: i + 1,
			safesOpened: safeMap.get(id) ?? 0,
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

/** casino.php leaderboard, shared by every viewer for LEADERBOARD_TTL_MS. */
export const casinoLeaderboard = (): Promise<CasinoLeaderboardRow[]> =>
	cached("casino:leaderboard", LEADERBOARD_TTL_MS, () =>
		computeCasinoLeaderboard()
	);

/** Live snapshot for the hub cards. */
export async function casinoOverview() {
	const [safe, lottery, activeGiveaways, giveawayPot] = await Promise.all([
		ensureActiveSafe(),
		ensureOpenLottery(),
		GiveawayModel.countDocuments({ status: "active" }),
		GiveawayModel.aggregate<{ pot: number }>([
			{ $match: { status: "active" } },
			{ $group: { _id: null, pot: { $sum: "$pot" } } },
		]),
	]);
	return {
		giveaways: { active: activeGiveaways, pot: giveawayPot[0]?.pot ?? 0 },
		lottery: {
			drawAt: lottery.drawAt,
			number: lottery.number,
			pot: lottery.pot,
			ticketCount: lottery.ticketCount,
		},
		safe: {
			attemptCount: safe.attemptCount,
			number: safe.number,
			pot: safe.pot,
			startedAt: safe.startedAt,
		},
	};
}
