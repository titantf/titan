// Profile Analysis + Sessions tabs and Hours Played (legacy profiles.php:
// connect / disconnect charts and the `mostactive` playtime row). Read-only
// over the servers package's ServerConnect / ServerDisconnect / ServerPlaytime.

import type {
	AnalysisBucket,
	AnalysisRange,
	AnalysisServer,
	Playtime,
	ProfileAnalysis,
	ProfileSession,
} from "@hype/contracts/social";
import {
	ServerConnectModel,
	ServerDisconnectModel,
	ServerPlaytimeModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import {
	type ChatServerNames,
	chatServerNames,
	hostnamePlace,
	serverLabel,
} from "../chat/server-names";
import { chartZone, DAY_MS, dayIn, dayKey, dayStart } from "../core/zone-days";
import { zoneOffsetMinutes } from "../game/core/zone";
import { reasonWords } from "../servers/disconnects";
import { cached } from "../stats/cache";

/** Legacy month window (2629746 s). */
const MONTH_MS = 2_629_746_000;
const SERVER_LIMIT = 20;
/** The servers are the same for every range: one read while a player looks. */
const SERVERS_TTL_MS = 60_000;

/** Monday-first (legacy ORDER BY FIELD(DAYNAME…, 'Monday', …)). */
export const WEEKDAYS = [
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
	"Sunday",
] as const;

const pad = (n: number) => String(n).padStart(2, "0");

/** Bucket labels on the clock of `zone` for a range, oldest first. */
export function bucketLabels(
	range: AnalysisRange,
	now: Date,
	zone = "UTC"
): string[] {
	if (range === "day") {
		return Array.from({ length: 24 }, (_, h) => `${pad(h)}:00`);
	}
	if (range === "week") {
		const today = dayIn(now.getTime(), zone);
		return Array.from({ length: 7 }, (_, i) =>
			dayKey(today - (6 - i) * DAY_MS)
		);
	}
	return [...WEEKDAYS];
}

/** Bucket label of one timestamp on the clock of `zone`. */
export function bucketOf(range: AnalysisRange, at: Date, zone = "UTC"): string {
	// The wall clock of the zone, read through the UTC getters.
	const wall = new Date(
		at.getTime() + zoneOffsetMinutes(zone, at.getTime()) * 60_000
	);
	if (range === "day") {
		return `${pad(wall.getUTCHours())}:00`;
	}
	if (range === "week") {
		return wall.toISOString().slice(0, 10);
	}
	// getUTCDay: 0 = Sunday → index 6.
	return WEEKDAYS[(wall.getUTCDay() + 6) % 7] ?? "Monday";
}

function since(range: AnalysisRange, now: Date, zone: string): Date | null {
	switch (range) {
		case "day":
			return new Date(now.getTime() - DAY_MS);
		case "week": {
			// Start of the zone's day six days ago (the 7 labelled days).
			const today = dayIn(now.getTime(), zone);
			return new Date(dayStart(today - 6 * DAY_MS, zone));
		}
		case "month":
			return new Date(now.getTime() - MONTH_MS);
		default:
			return null;
	}
}

/** Mongo expression producing the same label as `bucketOf`. */
function bucketExpr(range: AnalysisRange, zone: string) {
	if (range === "day") {
		return {
			$dateToString: { date: "$createdAt", format: "%H:00", timezone: zone },
		};
	}
	if (range === "week") {
		return {
			$dateToString: {
				date: "$createdAt",
				format: "%Y-%m-%d",
				timezone: zone,
			},
		};
	}
	// $isoDayOfWeek: 1 = Monday … 7 = Sunday.
	return { $isoDayOfWeek: { date: "$createdAt", timezone: zone } };
}

const labelOf = (range: AnalysisRange, key: string | number) =>
	typeof key === "number" && range !== "day" && range !== "week"
		? (WEEKDAYS[key - 1] ?? "Monday")
		: String(key);

export async function playtimeOf(steamId: string): Promise<Playtime | null> {
	const row = await ServerPlaytimeModel.findOne({ steamId })
		.select("blu red spectator total")
		.lean();
	return row
		? {
				blu: row.blu ?? 0,
				red: row.red ?? 0,
				spectator: row.spectator ?? 0,
				total: row.total ?? 0,
			}
		: null;
}

/**
 * What a row calls its server. A server that had no name yet stored its
 * address: that one takes the name the server list knows now (#2162).
 */
/** A place in front of a name as servers wrote it before ("SG - Sandbox", "FR | MvM"). */
const OLD_PLACE_RE = /^([A-Z]{2})\s*[|-]\s+(?=\S)/;

const nameOf = (
	names: ChatServerNames,
	ip: string | null | undefined,
	stored: string | null | undefined
): string => {
	if (!stored) {
		return "Unknown";
	}
	const server = names.get(ip || stored) ?? names.get(stored);
	return serverLabel(server, stored).replace(OLD_PLACE_RE, "[$1] ");
};

/**
 * The server of one session. A server can move to another place and keep its
 * address, so the place in the name saved with the session wins.
 */
export const sessionServer = (
	names: ChatServerNames,
	ip: string | null | undefined,
	stored: string | null | undefined
): string =>
	stored && hostnamePlace(stored)
		? serverLabel(undefined, stored)
		: nameOf(names, ip, stored);

/**
 * One row per name, most sessions first. A server that moved has a row for each
 * of its addresses, and the page shows only the name (#4412).
 */
export function mergedServers(
	rows: readonly AnalysisServer[]
): AnalysisServer[] {
	const byName = new Map<string, AnalysisServer>();
	for (const row of rows) {
		const same = byName.get(row.server);
		byName.set(
			row.server,
			same
				? {
						...same,
						seconds: same.seconds + row.seconds,
						sessions: same.sessions + row.sessions,
					}
				: row
		);
	}
	return [...byName.values()]
		.sort((a, b) => b.sessions - a.sessions)
		.slice(0, SERVER_LIMIT);
}

async function servers(steamId: string): Promise<AnalysisServer[]> {
	const [names, connects, disconnects] = await Promise.all([
		chatServerNames(),
		ServerConnectModel.aggregate<{
			_id: string;
			server: string;
			sessions: number;
		}>([
			{ $match: { steamId } },
			{
				$group: {
					_id: "$ip",
					server: { $last: "$server" },
					sessions: { $sum: 1 },
				},
			},
			{ $sort: { sessions: -1 } },
		]),
		ServerDisconnectModel.aggregate<{ _id: string; seconds: number }>([
			{ $match: { steamId } },
			{ $group: { _id: "$ip", seconds: { $sum: "$sessionTime" } } },
		]),
	]);
	const secondsByIp = new Map(disconnects.map((d) => [d._id, d.seconds]));
	return mergedServers(
		connects.map((c) => ({
			ip: c._id ?? "",
			seconds: secondsByIp.get(c._id) ?? 0,
			server: nameOf(names, c._id, c.server),
			sessions: c.sessions,
		}))
	);
}

/** GET /profiles/:steamId/analysis — sessions + playtime per bucket, favourite servers, team playtime. */
export async function profileAnalysis(
	steamId: string,
	range: AnalysisRange,
	now = new Date(),
	timezone?: string
): Promise<ProfileAnalysis> {
	const zone = chartZone(timezone);
	const from = since(range, now, zone);
	const match = { steamId, ...(from ? { createdAt: { $gte: from } } : {}) };
	const [connects, disconnects, serverRows, playtime] = await Promise.all([
		ServerConnectModel.aggregate<{ _id: string | number; n: number }>([
			{ $match: match },
			{ $group: { _id: bucketExpr(range, zone), n: { $sum: 1 } } },
		]),
		ServerDisconnectModel.aggregate<{ _id: string | number; n: number }>([
			{ $match: match },
			{ $group: { _id: bucketExpr(range, zone), n: { $sum: "$sessionTime" } } },
		]),
		cached(`profile:servers:${steamId}`, SERVERS_TTL_MS, () =>
			servers(steamId)
		),
		playtimeOf(steamId),
	]);
	const buckets = new Map<string, AnalysisBucket>(
		bucketLabels(range, now, zone).map((label) => [
			label,
			{ label, seconds: 0, sessions: 0 },
		])
	);
	for (const row of connects) {
		const bucket = buckets.get(labelOf(range, row._id));
		if (bucket) {
			bucket.sessions += row.n;
		}
	}
	for (const row of disconnects) {
		const bucket = buckets.get(labelOf(range, row._id));
		if (bucket) {
			bucket.seconds += row.n;
		}
	}
	return {
		buckets: [...buckets.values()],
		playtime,
		range,
		servers: serverRows,
	};
}

/** GET /profiles/:steamId/sessions — recent sessions (legacy: last 50 disconnects), newest first. */
export async function listSessions(
	steamId: string,
	cursor: string | undefined,
	limit: number
): Promise<{ items: ProfileSession[]; nextCursor: string | null }> {
	const docs = await ServerDisconnectModel.find({
		steamId,
		...cursorFilter(cursor, "createdAt", -1),
	})
		.sort("-createdAt -_id")
		.limit(limit + 1)
		.select("createdAt ip map reason server hostname sessionTime")
		.lean();
	const page = cursorPage(docs, limit, (d) => ({ id: d._id, v: d.createdAt }));
	const names = await chatServerNames();
	return {
		items: page.items.map((d) => ({
			endedAt: createdIsoOf(d),
			id: String(d._id),
			ip: d.ip ?? "",
			map: d.map ?? "",
			reason: reasonWords(d.reason ?? ""),
			seconds: d.sessionTime ?? 0,
			server: sessionServer(names, d.ip, d.server || d.hostname),
		})),
		nextCursor: page.nextCursor,
	};
}
