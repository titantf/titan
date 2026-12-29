// Staff console home (#1333): the network and staff numbers of a 7, 30 or 90
// day range, each with the same length of time before it, plus the servers
// now, Team levels this week, and the reports and ban appeals that wait. A day
// is a day in the zone the caller asks for (../core/zone-days.ts), UTC without
// one.
//
// Sources: players and hours from the network-wide "all" player-count
// samples (raw and hourly rollups, ../stats/samples.ts); new players from
// profile join dates; staff actions from the Team levels ledger (bans, mutes,
// gags, kicks and decided appeals, paid or not; one action can have several
// rows) and staff ticket replies. The range numbers are kept CACHE_MS per
// range and zone; the servers and the queues are read on every call.
import { staffRoleQuery } from "@hype/auth";
import {
	ADMIN_OVERVIEW_RANGE_DAYS,
	type AdminOverviewRange,
	type AdminOverviewSeries,
	type OverviewActionsDay,
	type OverviewKpi,
	type OverviewPlayersDay,
	type OverviewServer,
	type OverviewTeamMember,
} from "@hype/contracts/admin-overview";
import { adminLevelForXp, adminRankForLevel } from "@hype/contracts/admin-xp";
import {
	AdminXpEventModel,
	BanAppealMessageModel,
	type mongoose,
	PlayerReportModel,
	ProfileModel,
	SERVER_STAT_ALL,
	SupportReplyModel,
	UserModel,
} from "@hype/db";

import { ONE_PER_ACTION } from "../admin-xp/staff-profile";
import { loadProfileCards } from "../core/user-cards";
import { chartZone, dayIn, dayKey, dayOf, dayStart } from "../core/zone-days";
import { getServerViews } from "../servers/live";
import { aggregateSamples, DAY_MS, HOUR_MS, hourStart } from "../stats/samples";
import { SERVER_STAT_SLOT_MS } from "../stats/server-stat";
import { copiedTicketIds, MOVED_STORES } from "../support/cases";
import { SITE_AUTHOR_ID } from "../support/people";
import { STATUS_VALUES } from "../support/ticket-query";
import { countWaitingAppeals } from "./ban-appeals";

const CACHE_MS = 5 * 60_000;
/** A live server without a sign of life for this long shows as slow. */
const SLOW_AFTER_MS = 2 * 60_000;
const SLOT_HOURS = SERVER_STAT_SLOT_MS / HOUR_MS;
const TEAM_WEEK_SIZE = 5;

/** The network-wide sample rows (legacy wrote 'All' and 'ALL' too). */
const ALL_IPS = { $in: [SERVER_STAT_ALL, "All", "ALL"] };

type ActionKind = Exclude<keyof OverviewActionsDay, "day">;
/** Counted source (or "ticket") → chart series; a gag counts with the mutes. */
const ACTION_OF: Record<string, ActionKind> = {
	appeal: "appeal",
	ban: "ban",
	kick: "kick",
	mute: "mute",
	ticket: "ticket",
};
const LEDGER_SOURCES = ["appeal", "ban", "gag", "kick", "mute"];

interface Windows {
	/** When the first day of the charts begins (the range's days end today). */
	dayFrom: Date;
	days: number;
	/** The first day of the charts, as ../core/zone-days.ts writes days. */
	firstDay: number;
	/** Start of the range: `days` × 24 h before now. */
	from: Date;
	now: Date;
	/** Start of the time before the range, as long as the range. */
	prevFrom: Date;
	/** The zone the days are cut in. */
	zone: string;
}

function windowsOf(
	range: AdminOverviewRange,
	now: Date,
	zone: string
): Windows {
	const days = ADMIN_OVERVIEW_RANGE_DAYS[range];
	const firstDay = dayIn(now.getTime(), zone) - (days - 1) * DAY_MS;
	return {
		dayFrom: new Date(dayStart(firstDay, zone)),
		days,
		firstDay,
		from: new Date(now.getTime() - days * DAY_MS),
		now,
		prevFrom: new Date(now.getTime() - 2 * days * DAY_MS),
		zone,
	};
}

/** "YYYY-MM-DD" of every day of the charts, oldest first. */
function dayKeys(w: Windows): string[] {
	return Array.from({ length: w.days }, (_, i) =>
		dayKey(w.firstDay + i * DAY_MS)
	);
}

/** The range or the time before it, as a group key. */
const half = (field: string, from: Date) => ({
	$cond: [{ $gte: [field, from] }, "cur", "prev"],
});

interface Halves {
	_id: "cur" | "prev";
	n: number;
}

const same = (n: number) => n;

/** A KPI from the two halves; no `previous` when nothing was there before. */
function kpiOf(rows: Halves[], round = same): OverviewKpi {
	const cur = rows.find((r) => r._id === "cur")?.n ?? 0;
	const prev = rows.find((r) => r._id === "prev")?.n ?? 0;
	return { previous: prev > 0 ? round(prev) : null, value: round(cur) };
}

const hoursOf = (positiveSlots: number) =>
	Math.round(positiveSlots * SLOT_HOURS);

interface PlayerFacets {
	daily: { _id: string; peak: number | null; pos: number }[];
	totals: Halves[];
}

/** Peak players and hours per day, and the hours of both halves. */
async function readPlayers(w: Windows) {
	const [facets] = await aggregateSamples<PlayerFacets>(
		{ from: w.prevFrom, ip: ALL_IPS, to: w.now },
		[
			{
				$facet: {
					daily: [
						{ $match: { date: { $gte: w.dayFrom } } },
						{
							$group: {
								_id: dayOf("$date", w.zone),
								peak: { $max: "$humansMax" },
								pos: { $sum: "$humansPosSum" },
							},
						},
					],
					totals: [
						{
							$group: {
								_id: half("$date", w.from),
								n: { $sum: "$humansPosSum" },
							},
						},
					],
				},
			},
		]
	);
	const daily = new Map(
		(facets?.daily ?? []).map((d) => [
			d._id,
			{ hours: hoursOf(d.pos), peak: Math.max(0, d.peak ?? 0) },
		])
	);
	return { daily, hours: kpiOf(facets?.totals ?? [], hoursOf) };
}

/** Average people online in the hour one range ago; null without samples. */
async function onlineThen(w: Windows): Promise<number | null> {
	const at = hourStart(w.now.getTime() - w.days * DAY_MS);
	const [row] = await aggregateSamples<{ h: number; n: number }>(
		{ from: at, ip: ALL_IPS, to: new Date(at.getTime() + HOUR_MS) },
		[{ $group: { _id: null, h: { $sum: "$humansSum" }, n: { $sum: "$n" } } }]
	);
	if (!row || row.n <= 0) {
		return null;
	}
	const people = Math.round(row.h / row.n);
	return people > 0 ? people : null;
}

interface CountFacets<K> {
	daily: { _id: K; n: number }[];
	totals: Halves[];
}

/** Rows per day (keyed by `key`) since the first chart day, and per half. */
const facetsOf = (w: Windows, date: string, key: unknown) => ({
	$facet: {
		daily: [
			{ $match: { [date]: { $gte: w.dayFrom } } },
			{ $group: { _id: key, n: { $sum: 1 } } },
		],
		totals: [{ $group: { _id: half(`$${date}`, w.from), n: { $sum: 1 } } }],
	},
});

async function readNewPlayers(w: Windows) {
	const [facets] = await ProfileModel.aggregate<CountFacets<string>>([
		{ $match: { joinedAt: { $gte: w.prevFrom, $lt: w.now } } },
		facetsOf(w, "joinedAt", dayOf("$joinedAt", w.zone)),
	]);
	return {
		daily: new Map((facets?.daily ?? []).map((d) => [d._id, d.n])),
		kpi: kpiOf(facets?.totals ?? []),
	};
}

type ActionFacets = CountFacets<{ day: string; source: string }>;

/** Bans, mutes, kicks and appeals from the ledger; staff replies to every kind of record. */
async function readActions(w: Windows) {
	const span = { $gte: w.prevFrom, $lt: w.now };
	// The replies of a ticket that got a record of its own count there (#1629).
	const copied = await copiedTicketIds();
	const staffReplies = (where: { ticketId?: { $nin: typeof copied } }) => [
		{
			$match: {
				...where,
				createdAt: span,
				staff: true,
				// What the site posts itself (an appeal's outcome, an idle close).
				userId: { $ne: SITE_AUTHOR_ID },
			},
		},
		facetsOf(w, "createdAt", {
			day: dayOf("$createdAt", w.zone),
			source: { $literal: "ticket" },
		}),
	];
	const [[ledger], [replies], [appealReplies], ...moved] = await Promise.all([
		AdminXpEventModel.aggregate<ActionFacets>([
			{
				$match: {
					createdAt: span,
					kind: "grant",
					source: { $in: LEDGER_SOURCES },
				},
			},
			ONE_PER_ACTION,
			facetsOf(w, "createdAt", {
				day: dayOf("$createdAt", w.zone),
				source: "$_id.source",
			}),
		]),
		SupportReplyModel.aggregate<ActionFacets>(
			staffReplies({ ticketId: { $nin: copied } })
		),
		BanAppealMessageModel.aggregate<ActionFacets>(staffReplies({})),
		...MOVED_STORES.map(({ messages }) =>
			messages.aggregate<ActionFacets>(staffReplies({}))
		),
	]);
	const facets = [ledger, replies, appealReplies, ...moved.map(([row]) => row)];
	const daily = new Map<string, Partial<Record<ActionKind, number>>>();
	for (const r of facets.flatMap((f) => f?.daily ?? [])) {
		const kind = ACTION_OF[r._id.source];
		if (!kind) {
			continue;
		}
		const day = daily.get(r._id.day) ?? {};
		day[kind] = (day[kind] ?? 0) + r.n;
		daily.set(r._id.day, day);
	}
	const totals = facets.flatMap((f) => f?.totals ?? []);
	const sum = (key: Halves["_id"]) =>
		totals.filter((t) => t._id === key).reduce((n, t) => n + t.n, 0);
	return {
		daily,
		kpi: kpiOf([
			{ _id: "cur", n: sum("cur") },
			{ _id: "prev", n: sum("prev") },
		]),
	};
}

interface StaffFace {
	_id: unknown;
	image?: string | null;
	name?: string | null;
	steamId?: string | null;
}

/** XP per staff member (all time, or the rows matching `match`). */
/** Team levels XP of one staff member (`_id` is their user id). */
interface XpGain {
	_id: mongoose.Types.ObjectId;
	xp: number;
}

const xpPerUser = (match: Record<string, unknown>) =>
	AdminXpEventModel.aggregate<XpGain>([
		{ $match: match },
		{ $group: { _id: "$userId", xp: { $sum: "$xp" } } },
	]);

/** Current staff with the most Team levels XP gained in the last 7 days. */
async function readTeamWeek(now: Date): Promise<OverviewTeamMember[]> {
	const since = new Date(now.getTime() - 7 * DAY_MS);
	const gains = (await xpPerUser({ createdAt: { $gte: since } }))
		.filter((g) => g.xp > 0)
		.sort((a, b) => b.xp - a.xp);
	if (gains.length === 0) {
		return [];
	}
	const users = await UserModel.find({
		_id: { $in: gains.map((g) => g._id) },
		role: staffRoleQuery(),
	})
		.select({ image: 1, name: 1, steamId: 1 })
		.lean<StaffFace[]>();
	const byId = new Map(users.map((u) => [String(u._id), u]));
	const top = gains
		.filter((g) => byId.has(String(g._id)))
		.slice(0, TEAM_WEEK_SIZE);
	const totals = await xpPerUser({ userId: { $in: top.map((g) => g._id) } });
	const totalOf = new Map(totals.map((t) => [String(t._id), t.xp]));
	const cards = await loadProfileCards(top.map((g) => g._id));
	return top.map((g) => {
		const id = String(g._id);
		const user = byId.get(id);
		const card = cards.get(id);
		const level = adminLevelForXp(totalOf.get(id) ?? 0);
		return {
			avatar: card?.avatar || user?.image || null,
			level,
			name: card?.name || user?.name || user?.steamId || id,
			rank: adminRankForLevel(level),
			steamId: user?.steamId ?? null,
			userId: id,
			xpGained: g.xp,
		};
	});
}

type RangeNumbers = Omit<
	AdminOverviewSeries,
	"needs" | "onlineNow" | "servers"
> & { onlinePrevious: number | null };

async function rangeNumbers(
	range: AdminOverviewRange,
	now: Date,
	zone: string
): Promise<RangeNumbers> {
	const w = windowsOf(range, now, zone);
	const [players, newPlayers, actions, onlinePrevious, teamWeek] =
		await Promise.all([
			readPlayers(w),
			readNewPlayers(w),
			readActions(w),
			onlineThen(w),
			readTeamWeek(now),
		]);
	const keys = dayKeys(w);
	const playersDaily: OverviewPlayersDay[] = keys.map((day) => ({
		day,
		hours: players.daily.get(day)?.hours ?? 0,
		newPlayers: newPlayers.daily.get(day) ?? 0,
		peakPlayers: players.daily.get(day)?.peak ?? 0,
	}));
	const actionsDaily: OverviewActionsDay[] = keys.map((day) => {
		const d = actions.daily.get(day) ?? {};
		return {
			appeal: d.appeal ?? 0,
			ban: d.ban ?? 0,
			day,
			kick: d.kick ?? 0,
			mute: d.mute ?? 0,
			ticket: d.ticket ?? 0,
		};
	});
	return {
		actionsDaily,
		generatedAt: now.toISOString(),
		hoursPlayed: players.hours,
		newPlayers: newPlayers.kpi,
		onlinePrevious,
		playersDaily,
		range,
		staffActions: actions.kpi,
		teamWeek,
	};
}

/** By range and zone; old ones go when a new one comes in. */
const cache = new Map<string, { at: number; data: Promise<RangeNumbers> }>();

/** The range numbers, worked out at most once per CACHE_MS per range and zone. */
function cachedRangeNumbers(
	range: AdminOverviewRange,
	now: Date,
	zone: string
) {
	const key = `${range} ${zone}`;
	const hit = cache.get(key);
	if (hit && now.getTime() - hit.at < CACHE_MS) {
		return hit.data;
	}
	for (const [old, { at }] of cache) {
		if (now.getTime() - at >= CACHE_MS) {
			cache.delete(old);
		}
	}
	const data = rangeNumbers(range, now, zone);
	cache.set(key, { at: now.getTime(), data });
	// A failed read is not kept: the next call tries again.
	data.catch(() => {
		if (cache.get(key)?.data === data) {
			cache.delete(key);
		}
	});
	return data;
}

const HEALTH_ORDER: Record<OverviewServer["health"], number> = {
	down: 2,
	ok: 0,
	slow: 1,
};

function healthOf(
	live: boolean,
	lastBeat: string | null,
	now: Date
): OverviewServer["health"] {
	if (!live) {
		return "down";
	}
	const beat = lastBeat ? Date.parse(lastBeat) : 0;
	return now.getTime() - beat > SLOW_AFTER_MS ? "slow" : "ok";
}

/** Every listed server now: most players first, slow and down ones last. */
async function readServers(now: Date): Promise<OverviewServer[]> {
	const { views } = await getServerViews(now.getTime(), false);
	const rows = views.map((v): OverviewServer => {
		const s = v.state;
		return {
			flag: v.flagId || v.countryId,
			health: healthOf(Boolean(s && v.live), v.lastHeartbeatAt, now),
			id: v.serverId,
			map: s ? s.mapName || s.map : "",
			maxPlayers: s?.slots ?? 0,
			name: s?.hostname || v.alias || v.address,
			players: s?.players ?? 0,
		};
	});
	return rows.sort(
		(a, b) =>
			HEALTH_ORDER[a.health] - HEALTH_ORDER[b.health] ||
			b.players - a.players ||
			a.name.localeCompare(b.name)
	);
}

/** Player and content reports that need a reply (open, or the player answered). */
const reportsWaiting = () =>
	PlayerReportModel.countDocuments({
		status: { $in: [...STATUS_VALUES["needs-reply"]] },
	});

export async function adminOverviewSeries(
	range: AdminOverviewRange,
	{ now = new Date(), timezone }: { now?: Date; timezone?: string } = {}
): Promise<AdminOverviewSeries> {
	const [numbers, servers, reports, banAppeals] = await Promise.all([
		cachedRangeNumbers(range, now, chartZone(timezone)),
		readServers(now),
		reportsWaiting(),
		countWaitingAppeals(),
	]);
	const { onlinePrevious, ...rest } = numbers;
	return {
		...rest,
		needs: { banAppeals, reports },
		onlineNow: {
			previous: onlinePrevious,
			value: servers.reduce((n, s) => n + s.players, 0),
		},
		servers,
	};
}
