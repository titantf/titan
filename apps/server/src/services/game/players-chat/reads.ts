// Read endpoints of the players-chat domain (ARCHITECTURE.md §13): today hub,
// leaderboards, upcoming events, random bot names and the network-wide online
// count. They only read; the stats/events/servers services own the data.
import {
	EventModel,
	GamePresenceModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import { calculateLevel } from "../../core/level";
import { VISIBLE } from "../../events/access";
import { effectiveEnd, isLive } from "../../events/schedule";
import { activeNews } from "../../servers/game";
import { cached } from "../../stats/cache";
import { countryCode, countryName } from "../../stats/countries";
import { countryLeaderboard } from "../../stats/leaderboards";
import { SITE_URL } from "../../support/constants";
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
 * One-off website events that have not ended (legacy `event WHERE end > now
 * AND repeat_interval = '0' AND tags NOT LIKE '%Seasonal%'`, rows 207/209).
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
				repeatInterval: "none",
				tags: { $ne: "Seasonal" },
			})
				.sort({ startAt: 1 })
				.limit(100)
				.select("title startAt endAt")
				.lean<
					{ _id: unknown; endAt?: Date | null; startAt: Date; title: string }[]
				>();
			return rows
				.filter((e) => effectiveEnd(e).getTime() > now.getTime())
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
	weeklyRewards: { h10: boolean; h25: boolean; h50: boolean };
}

/** Newest shop items (legacy `store_items … ORDER BY item_id DESC LIMIT 5`). */
const GIFT_OR_EXP_RE = /Gift|EXPPack/iu;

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
	const [profile, week, month, news, items, events] = await Promise.all([
		ProfileModel.findOne({ steamId }, { weekly: 1 }).lean<{
			weekly?: Record<string, unknown>;
		}>(),
		secondsSince(steamId, now, 7),
		secondsSince(steamId, now, 30),
		activeNews(now),
		newestItems(),
		upcomingEvents(now),
	]);
	const [latest] = news;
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
		weeklyRewards: weeklyClaims(profile?.weekly),
	};
}

/* ------------------------------- leaderboards ------------------------------ */

export interface LeaderboardRow {
	country: string;
	level: number;
	name: string;
	rank: number;
	score: number;
	steamId: string;
}

/** Leaderboard pages are viewer-independent: shared for a minute per process. */
export const LEADERBOARD_CACHE_MS = 60_000;

/**
 * `GET /leaderboards/players?country=&page=` (rows 204–206; 6 per page like
 * the legacy panel). Served from the {score: -1, _id: 1} index and cached for
 * LEADERBOARD_CACHE_MS.
 */
export function leaderboardPlayers(input: {
	country?: string;
	page: number;
	size: number;
}): Promise<{ hasMore: boolean; items: LeaderboardRow[] }> {
	return cached(
		`game:leaderboard-players:${input.country ?? ""}:${input.page}:${input.size}`,
		LEADERBOARD_CACHE_MS,
		() => readLeaderboardPlayers(input)
	);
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
	const rows = await ProfileModel.find(filter, {
		country: 1,
		name: 1,
		score: 1,
		steamId: 1,
	})
		.sort([
			["score", -1],
			["_id", 1],
		])
		.skip(skip)
		.limit(input.size + 1)
		.lean<
			{ country?: string; name?: string; score?: number; steamId: string }[]
		>();
	return {
		hasMore: rows.length > input.size,
		items: rows.slice(0, input.size).map((p, i) => ({
			country: p.country
				? countryName(countryCode(p.country) ?? p.country)
				: "",
			level: calculateLevel(p.score ?? 0),
			name: stripGameMarkup(p.name || p.steamId, 64),
			rank: skip + i + 1,
			score: Math.floor(p.score ?? 0),
			steamId: p.steamId,
		})),
	};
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

/* ---------------------------------- misc ----------------------------------- */

/** `GET /players/random-names?count=` (legacy `SELECT name FROM user ORDER BY RAND()`, row 213). */
export async function randomNames(count: number): Promise<string[]> {
	const rows = await ProfileModel.aggregate<{ name: string }>([
		{ $match: { name: { $nin: ["", null] } } },
		{ $sample: { size: count } },
		{ $project: { _id: 0, name: 1 } },
	]);
	return rows
		.map((r) => stripGameMarkup(r.name, 32))
		.filter((n) => n.length > 0);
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
