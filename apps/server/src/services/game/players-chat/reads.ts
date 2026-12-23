// Read endpoints of the players-chat domain (ARCHITECTURE.md §13): today hub,
// leaderboards, upcoming events, random bot names and the network-wide online
// count. They only read; the stats/events/servers services own the data.
import {
	EventModel,
	GamePresenceModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import {
	type LeaderboardPlaytimeResponse,
	WEEKLY_REWARD_TIERS,
} from "@hype/game-contract";

import { levelTag, type ShownLevelSource } from "../../core/shown-level";
import { VISIBLE } from "../../events/access";
import { effectiveEnd, isLive } from "../../events/schedule";
import { activeNews } from "../../servers/game";
import { cached } from "../../stats/cache";
import { countryCode, countryName } from "../../stats/countries";
import { countryLeaderboard } from "../../stats/leaderboards";
import {
	type PlaytimePeriod,
	playtimeRanking,
} from "../../stats/playtime-leaderboard";
import { SITE_URL } from "../../support/constants";
import { type TimeXpToday, timeXpToday } from "../economy/playtime";
import { secondsSince, weeklyClaims } from "./playtime";
import { countryAliases } from "./section";
import { hoursOf, stripGameMarkup } from "./util";

/* --------------------------------- events --------------------------------- */

export interface UpcomingEvent {
	endAt: number;
	id: string;
	live: boolean;
	startAt: number;
	title: string;
	url: string;
}

const unix = (d: Date) => Math.floor(d.getTime() / 1000);

/**
 * Website events that have not ended (legacy `event WHERE end > now AND
 * tags NOT LIKE '%Seasonal%'`, rows 207/209). Recurring series are stored as a
 * root plus one child per occurrence; each series shows only its current or
 * next occurrence, so a daily series can't fill the list.
 */
export function upcomingEvents(now = new Date()): Promise<UpcomingEvent[]> {
	return cached(
		`game:events:${Math.floor(now.getTime() / 60_000)}`,
		60_000,
		async () => {
			const rows = await EventModel.find({
				...VISIBLE,
				$or: [
					{ endAt: { $gte: new Date(now.getTime() - 86_400_000) } },
					{ endAt: null },
				],
				tags: { $ne: "Seasonal" },
			})
				.sort({ startAt: 1 })
				.limit(300)
				.select("title startAt endAt parentId")
				.lean<
					{
						_id: unknown;
						endAt?: Date | null;
						parentId?: unknown;
						startAt: Date;
						title: string;
					}[]
				>();
			const seenSeries = new Set<string>();
			return rows
				.filter((e) => effectiveEnd(e).getTime() > now.getTime())
				.filter((e) => {
					const series = String(e.parentId ?? e._id);
					if (seenSeries.has(series)) {
						return false;
					}
					seenSeries.add(series);
					return true;
				})
				.slice(0, 25)
				.map((e) => ({
					endAt: unix(effectiveEnd(e)),
					id: String(e._id),
					live: isLive(e, now),
					startAt: unix(e.startAt),
					title: stripGameMarkup(e.title, 128),
					url: `${SITE_URL}/events/${String(e._id)}`,
				}));
		}
	);
}

/* ---------------------------------- today ---------------------------------- */

export interface TodayFeed {
	events: { active: UpcomingEvent[]; upcoming: UpcomingEvent[] };
	hoursMonth: number;
	hoursWeek: number;
	newestItems: {
		name: string;
		priceCents: number;
		quality: string;
		sale: number;
	}[];
	news: {
		count: number;
		latest: { at: number; link: string; title: string } | null;
	};
	/** Daily cap on base "Time Played" XP and what is left of it today (#199). */
	timeXp: TimeXpToday;
	weeklyRewards: { h10: boolean; h25: boolean; h50: boolean };
	/** The weekly playtime tiers in order: hours, what they pay, claimed this week. */
	weeklyTiers: { claimed: boolean; hours: number; label: string }[];
}

/** Newest shop items (legacy `store_items … ORDER BY item_id DESC LIMIT 5`). */
const GIFT_OR_EXP_RE = /Gift|EXPPack/i;

function newestItems() {
	return cached("game:today:newest", 60_000, async () => {
		const rows = await StoreItemModel.find({
			function: { $not: GIFT_OR_EXP_RE },
			price: { $ne: 0 },
			retiredAt: null,
		})
			.sort({ legacyId: -1, _id: -1 })
			.limit(5)
			.select("name quality price sale")
			.lean<
				{ name: string; price?: number; quality?: string; sale?: number }[]
			>();
		return rows.map((r) => ({
			name: stripGameMarkup(r.name, 96),
			priceCents: r.price ?? 0,
			quality: r.quality ?? "",
			sale: r.sale ?? 0,
		}));
	});
}

/** `GET /players/:id/today` (legacy titan/today/menu.sp, rows 207–210). */
export async function todayFeed(
	steamId: string,
	now = new Date()
): Promise<TodayFeed> {
	const [profile, week, month, news, items, events, timeXp] = await Promise.all(
		[
			ProfileModel.findOne({ steamId }, { weekly: 1 }).lean<{
				weekly?: Record<string, unknown>;
			}>(),
			secondsSince(steamId, now, 7),
			secondsSince(steamId, now, 30),
			activeNews(now),
			newestItems(),
			upcomingEvents(now),
			timeXpToday(steamId, now),
		]
	);
	const [latest] = news;
	const claims = weeklyClaims(profile?.weekly);
	return {
		events: {
			active: events.filter((e) => e.startAt <= unix(now)),
			upcoming: events.filter((e) => e.startAt > unix(now)),
		},
		hoursMonth: hoursOf(month),
		hoursWeek: hoursOf(week),
		news: {
			count: news.length,
			latest: latest
				? {
						at: unix(latest.startsAt),
						link: latest.link ?? "",
						title: stripGameMarkup(latest.title, 128),
					}
				: null,
		},
		newestItems: items,
		timeXp,
		weeklyRewards: claims,
		weeklyTiers: WEEKLY_REWARD_TIERS.map((tier) => ({
			claimed: claims[tier.key],
			hours: tier.hours,
			label: tier.label,
		})),
	};
}

/* ------------------------------- leaderboards ------------------------------ */

export interface LeaderboardRow {
	country: string;
	level: number;
	name: string;
	rank: number;
	/** Rebirths so far (#675): `level` counts since the last. Absent without one. */
	rebirths?: number;
	/** Lifetime XP, what the board is ranked by. */
	score: number;
	steamId: string;
}

/** Leaderboard pages are viewer-independent: shared for a minute per process. */
export const LEADERBOARD_CACHE_MS = 60_000;

/**
 * `GET /leaderboards/players?country=&page=` (rows 204–206; 6 per page like
 * the legacy panel). Served from the {score: -1, _id: 1} index and cached for
 * LEADERBOARD_CACHE_MS. With `around` (#156): the window of ranks around that
 * player instead of a page (see `leaderboardAround`).
 */
export function leaderboardPlayers(input: {
	around?: string;
	country?: string;
	page: number;
	size: number;
}): Promise<{ hasMore: boolean; items: LeaderboardRow[] }> {
	const { around } = input;
	if (around) {
		return cached(
			`game:leaderboard-around:${input.country ?? ""}:${around}:${input.size}`,
			LEADERBOARD_CACHE_MS,
			async () => ({
				hasMore: false,
				items: await leaderboardAround(around, input.country, input.size),
			})
		);
	}
	return cached(
		`game:leaderboard-players:${input.country ?? ""}:${input.page}:${input.size}`,
		LEADERBOARD_CACHE_MS,
		() => readLeaderboardPlayers(input)
	);
}

const ROW_FIELDS = {
	country: 1,
	name: 1,
	rebirth: 1,
	score: 1,
	steamId: 1,
} as const;

type BoardProfile = ShownLevelSource & {
	_id: mongoose.Types.ObjectId;
	country?: string;
	name?: string;
	steamId: string;
};

function toRow(p: BoardProfile, rank: number): LeaderboardRow {
	return {
		country: p.country ? countryName(countryCode(p.country) ?? p.country) : "",
		...levelTag(p),
		name: stripGameMarkup(p.name || p.steamId, 64),
		rank,
		score: Math.floor(p.score ?? 0),
		steamId: p.steamId,
	};
}

async function readLeaderboardPlayers(input: {
	country?: string;
	page: number;
	size: number;
}): Promise<{ hasMore: boolean; items: LeaderboardRow[] }> {
	const filter = input.country
		? { country: { $in: countryAliases(input.country) } }
		: {};
	const skip = input.page * input.size;
	const rows = await ProfileModel.find(filter, ROW_FIELDS)
		.sort([
			["score", -1],
			["_id", 1],
		])
		.skip(skip)
		.limit(input.size + 1)
		.lean<BoardProfile[]>();
	return {
		hasMore: rows.length > input.size,
		items: rows.slice(0, input.size).map((p, i) => toRow(p, skip + i + 1)),
	};
}

/** Rows shown above the player in an "around" window. */
export const AROUND_ABOVE = 5;

/**
 * The ranks around `steamId` on the XP board (global, or `country`'s): up to
 * AROUND_ABOVE players above, the player, the rest below, `size` rows in all.
 * Ranks match the paged board (score desc, then _id). Every read is a range on
 * the {score: -1, _id: 1} (or {country: 1, score: -1, _id: 1}) index: ties
 * with the player's score are read apart from the higher and lower scores.
 * Empty when the player has no profile or is not in `country`.
 */
export async function leaderboardAround(
	steamId: string,
	country: string | undefined,
	size: number
): Promise<LeaderboardRow[]> {
	const me = await ProfileModel.findOne(
		{ steamId },
		ROW_FIELDS
	).lean<BoardProfile>();
	if (!me) {
		return [];
	}
	const aliases = country ? countryAliases(country) : null;
	if (aliases && !aliases.includes(me.country ?? "")) {
		return [];
	}
	const base = aliases ? { country: { $in: aliases } } : {};
	const score = me.score ?? 0;
	const tiedAbove = { ...base, _id: { $lt: me._id }, score };
	const higher = { ...base, score: { $gt: score } };
	const [aboveTied, aboveHigher] = await Promise.all([
		ProfileModel.countDocuments(tiedAbove),
		ProfileModel.countDocuments(higher),
	]);
	const myRank = aboveTied + aboveHigher + 1;
	const wantAbove = Math.min(AROUND_ABOVE, size - 1, myRank - 1);
	const above = await nearest(
		tiedAbove,
		{ _id: -1 },
		higher,
		[
			["score", 1],
			["_id", -1],
		],
		wantAbove
	);
	const wantBelow = size - 1 - above.length;
	const below = await nearest(
		{ ...base, _id: { $gt: me._id }, score },
		{ _id: 1 },
		{ ...base, score: { $lt: score } },
		[
			["score", -1],
			["_id", 1],
		],
		wantBelow
	);
	return [
		...above.reverse().map((p, i) => toRow(p, myRank - above.length + i)),
		toRow(me, myRank),
		...below.map((p, i) => toRow(p, myRank + 1 + i)),
	];
}

/** Up to `limit` profiles nearest the player: ties first, then the next scores. */
async function nearest(
	tied: Record<string, unknown>,
	tiedSort: Record<string, 1 | -1>,
	next: Record<string, unknown>,
	nextSort: [string, 1 | -1][],
	limit: number
): Promise<BoardProfile[]> {
	if (limit <= 0) {
		return [];
	}
	const ties = await ProfileModel.find(tied, ROW_FIELDS)
		.sort(tiedSort)
		.limit(limit)
		.lean<BoardProfile[]>();
	if (ties.length >= limit) {
		return ties;
	}
	const rest = await ProfileModel.find(next, ROW_FIELDS)
		.sort(nextSort)
		.limit(limit - ties.length)
		.lean<BoardProfile[]>();
	return [...ties, ...rest];
}

/** `GET /leaderboards/nations` (row 203; the stats package's country leaderboard, cached 5 min). */
export function leaderboardNations() {
	return cached("game:nations", 5 * 60_000, async () => {
		const rows = await countryLeaderboard();
		return rows.slice(0, 250).map((r) => ({
			code: r.code ?? "",
			name: stripGameMarkup(r.name, 64),
			players: r.players,
			rank: r.rank,
			score: Math.floor(r.score),
		}));
	});
}

/**
 * `GET /leaderboards/playtime?period=&page=&size=` (#161): most time played,
 * this week (the last 7 UTC days) or all time, with the players' names. The
 * ranking is the website's (`services/stats/playtime-leaderboard.ts`).
 */
export function leaderboardPlaytime(input: {
	page: number;
	period: PlaytimePeriod;
	size: number;
}): Promise<LeaderboardPlaytimeResponse> {
	return cached(
		`game:leaderboard-playtime:${input.period}:${input.page}:${input.size}`,
		LEADERBOARD_CACHE_MS,
		async () => {
			const { hasMore, rows } = await playtimeRanking(
				input.period,
				input.page * input.size,
				input.size
			);
			const profiles = await ProfileModel.find(
				{ steamId: { $in: rows.map((r) => r.steamId) } },
				{ _id: 0, name: 1, steamId: 1 }
			).lean<{ name?: string; steamId: string }[]>();
			const names = new Map(profiles.map((p) => [p.steamId, p.name]));
			return {
				hasMore,
				items: rows.map((r) => ({
					name: stripGameMarkup(names.get(r.steamId) || r.steamId, 64),
					rank: r.rank,
					seconds: Math.floor(r.seconds),
					steamId: r.steamId,
				})),
			};
		}
	);
}

/* ---------------------------------- misc ----------------------------------- */

const NAME_POOL_SIZE = 500;
const NAME_POOL_MS = 60 * 60_000;

/** Random player names for bots; a pick reads every profile, so once an hour (#1467). */
const namePool = () =>
	cached("game:random-names", NAME_POOL_MS, async () => {
		const rows = await ProfileModel.aggregate<{ name: string }>([
			{ $match: { name: { $nin: ["", null] } } },
			{ $sample: { size: NAME_POOL_SIZE } },
			{ $project: { _id: 0, name: 1 } },
		]);
		return rows
			.map((r) => stripGameMarkup(r.name, 32))
			.filter((n) => n.length > 0);
	});

/** `GET /players/random-names?count=` (legacy `SELECT name FROM user ORDER BY RAND()`, row 213). */
export async function randomNames(count: number): Promise<string[]> {
	const pool = await namePool();
	// A random start in the already shuffled pool: other names on every call.
	const start = Math.floor(Math.random() * pool.length);
	return [...pool.slice(start), ...pool.slice(0, start)].slice(0, count);
}

/** Players with a live session anywhere (legacy titan.tf/api/playercount.html). */
export function onlineStats(now = new Date()) {
	return cached(
		`game:online:${Math.floor(now.getTime() / 30_000)}`,
		30_000,
		async () => {
			const live = {
				endedAt: null,
				lastSeenAt: { $gte: new Date(now.getTime() - 10 * 60_000) },
			};
			const [players, servers] = await Promise.all([
				GamePresenceModel.countDocuments(live),
				GamePresenceModel.distinct("serverId", live),
			]);
			return { players, servers: servers.length };
		}
	);
}
