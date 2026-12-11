// Guild totals for the leaderboard: the sum of the members' total XP
// (Profile.score) and play time (ServerPlaytime.total). A guild has at most
// GUILD_MAX_SEATS members, so one refresh reads at most that many rows of
// each. Membership changes refresh their guild at once (after commit); the
// `guild-stats` job re-sums the stalest guilds so XP earned in game shows.
import {
	GuildMemberModel,
	GuildModel,
	mongoose,
	ProfileModel,
	ServerPlaytimeModel,
} from "@hype/db";

import { logEvent } from "../../lib/request-log";
import { clearCache } from "../stats/cache";

/** Cache key prefix of the guild leaderboard pages. */
export const GUILD_LIST_CACHE = "guilds:list:";

type Id = string | mongoose.Types.ObjectId;

/** Re-sum one guild's totals. Returns false when the guild is gone. */
export async function refreshGuildStats(guildId: Id): Promise<boolean> {
	const id = new mongoose.Types.ObjectId(String(guildId));
	const members = await GuildMemberModel.find({ guildId: id })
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
	// undo a concurrent join and let the guild pass the cap).
	const result = await GuildModel.updateOne(
		{ _id: id },
		{ $set: { playtime, score, statsAt: new Date() } }
	);
	return result.matchedCount > 0;
}

/**
 * After a committed membership change: re-sum the guild and drop the cached
 * leaderboard pages. Never throws (the change itself already succeeded); a
 * failure is logged and the job catches up.
 */
export async function afterMembershipChange(guildId: Id): Promise<void> {
	try {
		await refreshGuildStats(guildId);
	} catch (error) {
		logEvent(
			"warn",
			{ action: "guilds.stats_refresh_failed", guildId: String(guildId) },
			error
		);
	}
	clearCache(GUILD_LIST_CACHE);
}

/** Job body: re-sum the `limit` guilds whose totals are oldest. */
export async function refreshStaleGuilds(
	limit: number,
	signal?: AbortSignal
): Promise<number> {
	const rows = await GuildModel.find({})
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
		// biome-ignore lint/performance/noAwaitInLoops: one guild at a time keeps the job's load flat
		if (await refreshGuildStats(row._id)) {
			done += 1;
		}
	}
	if (done > 0) {
		clearCache(GUILD_LIST_CACHE);
	}
	return done;
}
