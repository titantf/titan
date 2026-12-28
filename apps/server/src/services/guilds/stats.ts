// Guild totals for the boards. All time: the sum of the members' total XP
// (Profile.score) and play time (ServerPlaytime.total). This season (#1207,
// the default board): the members' season XP (SeasonPlayer.xp) plus the
// guild's weekly scores whose week ends in the season (a week is scored after
// its end, #3777), at SEASON_POINT_XP each (guilds-rules `seasonScoreOf`). A
// week that ends as the season does counts for the next one. A guild has at
// most GUILD_MAX_SEATS
// members, so one refresh reads at most that many rows of each. Membership
// changes refresh their guild at once (after commit); the `guild-stats` job
// re-sums the stalest guilds so XP earned in game shows, and zeroes the
// season numbers of every guild when a new season starts.
import { seasonScoreOf } from "@hype/contracts/guilds-rules";
import { WEEK_MS } from "@hype/contracts/guilds-week";
import {
	GuildMemberModel,
	GuildModel,
	GuildWeekScoreModel,
	mongoose,
	ProfileModel,
	SeasonPlayerModel,
	ServerPlaytimeModel,
} from "@hype/db";

import { logEvent } from "../../lib/request-log";
import { seasonAtTime } from "../progression/seasons/seasons";
import { clearCache } from "../stats/cache";

/** Cache key prefix of the guild leaderboard pages. */
export const GUILD_LIST_CACHE = "guilds:list:";

type Id = string | mongoose.Types.ObjectId;

/** The season the season board counts. */
export interface BoardSeason {
	endsAt: Date;
	number: number;
	startsAt: Date;
}

/** The season running at `at`; null before Season 1. */
export async function boardSeason(
	at = new Date()
): Promise<BoardSeason | null> {
	const season = await seasonAtTime(at);
	return season
		? {
				endsAt: season.endsAt,
				number: season.number,
				startsAt: season.startsAt,
			}
		: null;
}

/** A guild's season fields: its members' season XP and its weekly scores. */
export async function seasonTotals(
	guildId: mongoose.Types.ObjectId,
	userIds: mongoose.Types.ObjectId[],
	season: BoardSeason | null
): Promise<{
	seasonNumber: number;
	seasonPoints: number;
	seasonScore: number;
	seasonXp: number;
}> {
	if (!season) {
		return { seasonNumber: 0, seasonPoints: 0, seasonScore: 0, seasonXp: 0 };
	}
	const [players, weeks] = await Promise.all([
		userIds.length > 0
			? SeasonPlayerModel.find({
					season: season.number,
					userId: { $in: userIds },
				})
					.select("xp")
					.lean<{ xp?: number }[]>()
			: Promise.resolve([]),
		GuildWeekScoreModel.find({
			guildId,
			weekStart: {
				$gte: new Date(season.startsAt.getTime() - WEEK_MS),
				$lt: new Date(season.endsAt.getTime() - WEEK_MS),
			},
		})
			.select("score")
			.lean<{ score?: number }[]>(),
	]);
	const seasonXp = players.reduce((sum, p) => sum + (p.xp ?? 0), 0);
	const seasonPoints = weeks.reduce((sum, w) => sum + (w.score ?? 0), 0);
	return {
		seasonNumber: season.number,
		seasonPoints,
		seasonScore: seasonScoreOf(seasonXp, seasonPoints),
		seasonXp,
	};
}

/**
 * Re-sum one guild's totals (`season` once per job run; looked up when not
 * given). Returns false when the guild is gone.
 */
export async function refreshGuildStats(
	guildId: Id,
	season?: BoardSeason | null
): Promise<boolean> {
	const id = new mongoose.Types.ObjectId(String(guildId));
	const members = await GuildMemberModel.find({ guildId: id })
		.select("userId steamId")
		.lean<{ steamId?: string; userId: mongoose.Types.ObjectId }[]>();
	const steamIds = members.map((m) => m.steamId).filter(Boolean) as string[];
	const userIds = members.map((m) => m.userId);
	const [profiles, playtimes, seasonal] = await Promise.all([
		ProfileModel.find({ userId: { $in: userIds } })
			.select("score")
			.lean<{ score?: number }[]>(),
		steamIds.length > 0
			? ServerPlaytimeModel.find({ steamId: { $in: steamIds } })
					.select("total")
					.lean<{ total?: number }[]>()
			: Promise.resolve([]),
		seasonTotals(
			id,
			userIds,
			season === undefined ? await boardSeason() : season
		),
	]);
	const score = profiles.reduce((sum, p) => sum + (p.score ?? 0), 0);
	const playtime = playtimes.reduce((sum, p) => sum + (p.total ?? 0), 0);
	// memberCount is never written here: it is the cap guard and only moves by
	// $inc inside the membership transactions (a recount outside them could
	// undo a concurrent join and let the guild pass the cap).
	const result = await GuildModel.updateOne(
		{ _id: id },
		{ $set: { playtime, score, ...seasonal, statsAt: new Date() } }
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
	const season = await boardSeason();
	// A new season: every guild starts it at 0 (the refresh below fills in).
	const reset = season
		? await GuildModel.updateMany(
				{ seasonNumber: { $ne: season.number } },
				{
					$set: {
						seasonNumber: season.number,
						seasonPoints: 0,
						seasonScore: 0,
						seasonXp: 0,
					},
				}
			)
		: null;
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
		if (await refreshGuildStats(row._id, season)) {
			done += 1;
		}
	}
	if (done > 0 || (reset?.modifiedCount ?? 0) > 0) {
		clearCache(GUILD_LIST_CACHE);
	}
	return done;
}
