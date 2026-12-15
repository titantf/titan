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

const DAY_MS = 86_400_000;
/** Legacy month window (2629746 s). */
const MONTH_MS = 2_629_746_000;
const SERVER_LIMIT = 20;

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

/** Bucket labels (UTC) for a range, oldest first. */
export function bucketLabels(range: AnalysisRange, now: Date): string[] {
	if (range === "day") {
		return Array.from({ length: 24 }, (_, h) => `${pad(h)}:00`);
	}
	if (range === "week") {
		return Array.from({ length: 7 }, (_, i) =>
			new Date(now.getTime() - (6 - i) * DAY_MS).toISOString().slice(0, 10)
		);
	}
	return [...WEEKDAYS];
}

/** Bucket label (UTC) of one timestamp. */
export function bucketOf(range: AnalysisRange, at: Date): string {
	if (range === "day") {
		return `${pad(at.getUTCHours())}:00`;
	}
	if (range === "week") {
		return at.toISOString().slice(0, 10);
	}
	// getUTCDay: 0 = Sunday → index 6.
	return WEEKDAYS[(at.getUTCDay() + 6) % 7] ?? "Monday";
}

function since(range: AnalysisRange, now: Date): Date | null {
	switch (range) {
		case "day":
			return new Date(now.getTime() - DAY_MS);
		case "week": {
			// Start of the UTC day six days ago (the 7 labelled days).
			const today = Date.UTC(
				now.getUTCFullYear(),
				now.getUTCMonth(),
				now.getUTCDate()
			);
			return new Date(today - 6 * DAY_MS);
		}
		case "month":
			return new Date(now.getTime() - MONTH_MS);
		default:
			return null;
	}
}

/** Mongo expression producing the same label as `bucketOf` (UTC). */
function bucketExpr(range: AnalysisRange) {
	if (range === "day") {
		return {
			$dateToString: { date: "$createdAt", format: "%H:00", timezone: "UTC" },
		};
	}
	if (range === "week") {
		return {
			$dateToString: {
				date: "$createdAt",
				format: "%Y-%m-%d",
				timezone: "UTC",
			},
		};
	}
	// $isoDayOfWeek: 1 = Monday … 7 = Sunday.
	return { $isoDayOfWeek: { date: "$createdAt", timezone: "UTC" } };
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

async function servers(steamId: string): Promise<AnalysisServer[]> {
	const [connects, disconnects] = await Promise.all([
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
			{ $limit: SERVER_LIMIT },
		]),
		ServerDisconnectModel.aggregate<{ _id: string; seconds: number }>([
			{ $match: { steamId } },
			{ $group: { _id: "$ip", seconds: { $sum: "$sessionTime" } } },
		]),
	]);
	const secondsByIp = new Map(disconnects.map((d) => [d._id, d.seconds]));
	return connects.map((c) => ({
		ip: c._id ?? "",
		seconds: secondsByIp.get(c._id) ?? 0,
		server: c.server || "Unknown",
		sessions: c.sessions,
	}));
}

/** GET /profiles/:steamId/analysis — sessions + playtime per bucket, favourite servers, team playtime. */
export async function profileAnalysis(
	steamId: string,
	range: AnalysisRange,
	now = new Date()
): Promise<ProfileAnalysis> {
	const from = since(range, now);
	const match = { steamId, ...(from ? { createdAt: { $gte: from } } : {}) };
	const [connects, disconnects, serverRows, playtime] = await Promise.all([
		ServerConnectModel.aggregate<{ _id: string | number; n: number }>([
			{ $match: match },
			{ $group: { _id: bucketExpr(range), n: { $sum: 1 } } },
		]),
		ServerDisconnectModel.aggregate<{ _id: string | number; n: number }>([
			{ $match: match },
			{ $group: { _id: bucketExpr(range), n: { $sum: "$sessionTime" } } },
		]),
		servers(steamId),
		playtimeOf(steamId),
	]);
	const buckets = new Map<string, AnalysisBucket>(
		bucketLabels(range, now).map((label) => [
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
	return {
		items: page.items.map((d) => ({
			endedAt: createdIsoOf(d),
			id: String(d._id),
			ip: d.ip ?? "",
			map: d.map ?? "",
			reason: d.reason ?? "",
			seconds: d.sessionTime ?? 0,
			server: d.server || d.hostname || "Unknown",
		})),
		nextCursor: page.nextCursor,
	};
}
