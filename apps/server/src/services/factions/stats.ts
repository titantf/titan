// Faction totals for the leaderboard: the sum of the members' total XP
// (Profile.score) and play time (ServerPlaytime.total). A faction has at most
// FACTION_MEMBER_CAP members, so one refresh reads at most that many rows of
// each. Membership changes refresh their faction at once (after commit); the
// `faction-stats` job re-sums the stalest factions so XP earned in game shows.
import {
	FactionMemberModel,
	FactionModel,
	mongoose,
	ProfileModel,
	ServerPlaytimeModel,
} from "@hype/db";

import { logEvent } from "../../lib/request-log";
import { clearCache } from "../stats/cache";

/** Cache key prefix of the faction leaderboard pages. */
export const FACTION_LIST_CACHE = "factions:list:";

type Id = string | mongoose.Types.ObjectId;

/** Re-sum one faction's totals. Returns false when the faction is gone. */
export async function refreshFactionStats(factionId: Id): Promise<boolean> {
	const id = new mongoose.Types.ObjectId(String(factionId));
	const members = await FactionMemberModel.find({ factionId: id })
		.select("userId steamId")
		.lean<{ steamId?: string; userId: mongoose.Types.ObjectId }[]>();
	const steamIds = members.map((m) => m.steamId).filter(Boolean) as string[];
	const [profiles, playtimes] = await Promise.all([
		ProfileModel.find({ userId: { $in: members.map((m) => m.userId) } })
			.select("score")
			.lean<{ score?: number }[]>(),
		steamIds.length > 0
			? ServerPlaytimeModel.find({ steamId: { $in: steamIds } })
					.select("total")
					.lean<{ total?: number }[]>()
			: Promise.resolve([]),
	]);
	const score = profiles.reduce((sum, p) => sum + (p.score ?? 0), 0);
	const playtime = playtimes.reduce((sum, p) => sum + (p.total ?? 0), 0);
	// memberCount is never written here: it is the cap guard and only moves by
	// $inc inside the membership transactions (a recount outside them could
	// undo a concurrent join and let the faction pass the cap).
	const result = await FactionModel.updateOne(
		{ _id: id },
		{ $set: { playtime, score, statsAt: new Date() } }
	);
	return result.matchedCount > 0;
}

/**
 * After a committed membership change: re-sum the faction and drop the cached
 * leaderboard pages. Never throws (the change itself already succeeded); a
 * failure is logged and the job catches up.
 */
export async function afterMembershipChange(factionId: Id): Promise<void> {
	try {
		await refreshFactionStats(factionId);
	} catch (error) {
		logEvent(
			"warn",
			{ action: "factions.stats_refresh_failed", factionId: String(factionId) },
			error
		);
	}
	clearCache(FACTION_LIST_CACHE);
}

/** Job body: re-sum the `limit` factions whose totals are oldest. */
export async function refreshStaleFactions(
	limit: number,
	signal?: AbortSignal
): Promise<number> {
	const rows = await FactionModel.find({})
		.sort([
			["statsAt", 1],
			["_id", 1],
		])
		.limit(limit)
		.select("_id")
		.lean<{ _id: mongoose.Types.ObjectId }[]>();
	let done = 0;
	for (const row of rows) {
		if (signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one faction at a time keeps the job's load flat
		if (await refreshFactionStats(row._id)) {
			done += 1;
		}
	}
	if (done > 0) {
		clearCache(FACTION_LIST_CACHE);
	}
	return done;
}
