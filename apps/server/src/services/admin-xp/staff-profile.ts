// The Staff view of a staff member's profile (#1333): their Team level (the
// Team levels member view, ./summary.ts), 30-day numbers, Team XP per week,
// time on game servers and, for root, the follow ups asked of them. Staff
// only (routes/admin/staff-profile.ts); actions are paged in ./staff-actions.ts.
import { hasRole, highestRole } from "@hype/auth";
import { ADMIN_XP_SOURCES, type AdminXpSource } from "@hype/contracts/admin-xp";
import {
	STAFF_PASSIVE_SOURCES,
	STAFF_XP_SERIES,
	type StaffFollowupState,
	type StaffFollowups,
	type StaffPeriodCount,
	type StaffProfileView,
	type StaffServerHoursDay,
	type StaffTopServer,
	type StaffXpSeries,
	type StaffXpWeek,
	staffXpSeriesOf,
} from "@hype/contracts/staff-profile";
import {
	AdminXpEventModel,
	mongoose,
	RoleGrantModel,
	ServerDisconnectModel,
	ServerLogModel,
	type ServerLogStatus,
	UserModel,
} from "@hype/db";
import { unescapeLegacyQuotes } from "@hype/db/lib/legacy-text";

import { chartZone, dayIn, dayKey, dayOf, dayStart } from "../core/zone-days";
import { utcDayStart } from "./rules";
import { sourceRows, summarize } from "./summary";

type ObjectId = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;
const DAY_SECONDS = 86_400;
/** The KPI window and the time on servers chart. */
export const STAFF_PERIOD_DAYS = 30;
/** Weeks in "Team XP by week". */
export const STAFF_XP_WEEKS = 12;
const TOP_SERVERS = 5;
const FOLLOWUP_ROWS = 20;
/** No staff grant or log is older than this (legacy rows with no date sit at 1970). */
const FIRST_STAFF_DATE = Date.UTC(2000, 0, 1);

const passive = new Set<AdminXpSource>(STAFF_PASSIVE_SOURCES);
/** Ledger sources that are staff actions (not time on servers or Discord days). */
export const STAFF_ACTION_SOURCES = ADMIN_XP_SOURCES.filter(
	(s) => !passive.has(s)
);

/**
 * The source an action counts under. An in-game silence is one action with two
 * rows of the same `sourceId`, a mute and a gag: count by both and it is one.
 */
export const ACTION_SOURCE = {
	$cond: [{ $eq: ["$source", "gag"] }, "mute", "$source"],
};

/**
 * Stage: ledger rows of the whole team → one per action. An appeal has a row
 * for each person who voted on it (`<appeal>:<voter>`).
 */
export const ONE_PER_ACTION = {
	$group: {
		_id: {
			action: {
				$replaceOne: {
					find: { $concat: [":", { $toString: "$userId" }] },
					input: "$sourceId",
					replacement: "",
				},
			},
			source: ACTION_SOURCE,
		},
		createdAt: { $min: "$createdAt" },
	},
};

interface StaffUser {
	_id: ObjectId;
	name?: string | null;
	role?: string | null;
	steamId?: string | null;
}

/** A current staff member (mod and up), else null. */
export async function findStaffMember(
	userId: string
): Promise<StaffUser | null> {
	if (!mongoose.Types.ObjectId.isValid(userId)) {
		return null;
	}
	const user = await UserModel.findById(userId, {
		name: 1,
		role: 1,
		steamId: 1,
	}).lean<StaffUser>();
	return user && hasRole(user.role, "mod") ? user : null;
}

/** The Monday of a day's week (days as ../core/zone-days.ts writes them). */
const mondayOf = (day: number): number =>
	day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS;

const emptySeries = (): Record<StaffXpSeries, number> =>
	Object.fromEntries(STAFF_XP_SERIES.map((s) => [s, 0])) as Record<
		StaffXpSeries,
		number
	>;

/** Team XP per week and series, the last STAFF_XP_WEEKS weeks, oldest first. */
async function weeklyXp(
	userId: ObjectId,
	now: Date,
	zone: string
): Promise<StaffXpWeek[]> {
	const first =
		mondayOf(dayIn(now.getTime(), zone)) - (STAFF_XP_WEEKS - 1) * 7 * DAY_MS;
	const rows = await AdminXpEventModel.aggregate<{
		_id: { day: string; source: AdminXpSource };
		xp: number;
	}>([
		{
			$match: {
				createdAt: { $gte: new Date(dayStart(first, zone)), $lte: now },
				userId,
			},
		},
		{
			$group: {
				_id: {
					day: dayOf("$createdAt", zone),
					source: "$source",
				},
				xp: { $sum: "$xp" },
			},
		},
	]);
	const weeks = Array.from({ length: STAFF_XP_WEEKS }, (_, i) => ({
		week: dayKey(first + i * 7 * DAY_MS),
		xp: emptySeries(),
	}));
	for (const row of rows) {
		const at = Date.parse(`${row._id.day}T00:00:00Z`);
		const index = Math.floor((at - first) / (7 * DAY_MS));
		const week = weeks[index];
		if (week) {
			week.xp[staffXpSeriesOf(row._id.source)] += row.xp;
		}
	}
	return weeks;
}

const period = (value: number, previous: number): StaffPeriodCount => ({
	previous,
	value,
});

/** Actions, appeals decided and tickets closed: this period and the one before. */
async function actionCounts(userId: ObjectId, now: Date) {
	const from = new Date(now.getTime() - STAFF_PERIOD_DAYS * DAY_MS);
	const before = new Date(from.getTime() - STAFF_PERIOD_DAYS * DAY_MS);
	const rows = await AdminXpEventModel.aggregate<{
		_id: { recent: boolean; source: AdminXpSource };
		n: number;
	}>([
		{
			$match: {
				createdAt: { $gte: before, $lte: now },
				kind: "grant",
				source: { $in: STAFF_ACTION_SOURCES },
				userId,
			},
		},
		{
			$group: {
				_id: { action: "$sourceId", source: ACTION_SOURCE },
				createdAt: { $min: "$createdAt" },
			},
		},
		{
			$group: {
				_id: { recent: { $gte: ["$createdAt", from] }, source: "$_id.source" },
				n: { $sum: 1 },
			},
		},
	]);
	const sum = (recent: boolean, source?: AdminXpSource) =>
		rows
			.filter(
				(r) => r._id.recent === recent && (!source || r._id.source === source)
			)
			.reduce((total, r) => total + r.n, 0);
	return {
		actions: period(sum(true), sum(false)),
		appeals: period(sum(true, "appeal"), sum(false, "appeal")),
		tickets: period(sum(true, "report"), sum(false, "report")),
	};
}

const hoursOf = (seconds: number) => Math.round((seconds / 3600) * 10) / 10;

/**
 * Time on game servers from the session log (the same rows as the profile's
 * year of play): hours per day in `zone` for the last 30 days, the 30 before
 * as a total, and the top servers of the last 30 days.
 */
async function serverTime(
	steamId: string | null | undefined,
	now: Date,
	zone: string
) {
	const today = dayIn(now.getTime(), zone);
	const first = today - (STAFF_PERIOD_DAYS - 1) * DAY_MS;
	const before = first - STAFF_PERIOD_DAYS * DAY_MS;
	const days: StaffServerHoursDay[] = Array.from(
		{ length: STAFF_PERIOD_DAYS },
		(_, i) => ({ day: dayKey(first + i * DAY_MS), hours: 0 })
	);
	if (!steamId) {
		return { days, hours: period(0, 0), top: [] as StaffTopServer[] };
	}
	const since = (day: number) => ({ $gte: new Date(dayStart(day, zone)) });
	const [perDay, perServer] = await Promise.all([
		ServerDisconnectModel.aggregate<{ _id: string; seconds: number }>([
			{ $match: { createdAt: since(before), steamId } },
			{
				$group: {
					_id: dayOf("$createdAt", zone),
					seconds: { $sum: "$sessionTime" },
				},
			},
		]),
		ServerDisconnectModel.aggregate<{ _id: string; seconds: number }>([
			{ $match: { createdAt: since(first), steamId } },
			{
				$group: {
					_id: {
						$cond: [
							{ $gt: [{ $ifNull: ["$server", ""] }, ""] },
							"$server",
							{ $ifNull: ["$hostname", ""] },
						],
					},
					seconds: { $sum: "$sessionTime" },
				},
			},
			{ $sort: { seconds: -1 } },
			{ $limit: TOP_SERVERS + 1 },
		]),
	]);
	let earlier = 0;
	for (const row of perDay) {
		// A day has 86,400 seconds: overlapping or bad session rows never show more.
		const seconds = Math.min(Math.max(row.seconds, 0), DAY_SECONDS);
		const at = Date.parse(`${row._id}T00:00:00Z`);
		const day = days[Math.round((at - first) / DAY_MS)];
		if (day) {
			day.hours = hoursOf(seconds);
		} else if (at < first) {
			earlier += seconds;
		}
	}
	const recent = days.reduce((total, d) => total + d.hours, 0);
	const top = perServer
		.filter((row) => row.seconds > 0)
		.slice(0, TOP_SERVERS)
		.map((row) => ({
			hours: hoursOf(row.seconds),
			name: row._id || "Unknown server",
		}));
	return {
		days,
		hours: period(Math.round(recent * 10) / 10, hoursOf(earlier)),
		top,
	};
}

const knownDate = (date: Date | null | undefined) =>
	date instanceof Date && date.getTime() >= FIRST_STAFF_DATE ? date : null;

/**
 * The oldest known date, or null when Team XP was earned on a day before it:
 * then the date is only when the role was written down, not the real start.
 */
export function teamStart(
	known: readonly Date[],
	firstXp: Date | null | undefined
): string | null {
	if (known.length === 0) {
		return null;
	}
	const start = new Date(Math.min(...known.map((d) => d.getTime())));
	return firstXp && firstXp < utcDayStart(start) ? null : start.toISOString();
}

/**
 * On the team since: the start saved with the role, else the staff grant or
 * the first staff log, whichever is older.
 */
async function staffSince(user: StaffUser): Promise<string | null> {
	const [grant, firstLog, firstXp] = await Promise.all([
		RoleGrantModel.findOne(
			user.steamId
				? { $or: [{ userId: user._id }, { steamId: user.steamId }] }
				: { userId: user._id },
			{ createdAt: 1, staffSince: 1 }
		).lean<{ createdAt?: Date; staffSince?: Date }>(),
		ServerLogModel.findOne({ actorId: user._id }, { createdAt: 1 })
			.sort({ createdAt: 1 })
			.lean<{ createdAt?: Date }>(),
		AdminXpEventModel.findOne(
			{ kind: "grant", userId: user._id },
			{ createdAt: 1 }
		)
			.sort({ createdAt: 1 })
			.lean<{ createdAt?: Date }>(),
	]);
	if (grant?.staffSince) {
		return grant.staffSince.toISOString();
	}
	const known = [knownDate(grant?.createdAt), knownDate(firstLog?.createdAt)];
	return teamStart(
		known.filter((d): d is Date => d !== null),
		firstXp?.createdAt
	);
}

async function lastActionAt(userId: ObjectId): Promise<string | null> {
	const last = await AdminXpEventModel.findOne(
		{ kind: "grant", source: { $in: STAFF_ACTION_SOURCES }, userId },
		{ createdAt: 1 }
	)
		.sort({ createdAt: -1 })
		.lean<{ createdAt: Date }>();
	return last ? last.createdAt.toISOString() : null;
}

const FOLLOWUP_STATE: Record<string, StaffFollowupState> = {
	accepted: "reviewed",
	// Not accepted: the staff member has to write it again.
	not_accepted: "asked",
	rejected: "asked",
	required: "asked",
	submitted: "written",
};

/** Root only: follow ups asked of this staff member, newest first, and counts. */
async function followupsOf(userId: ObjectId): Promise<StaffFollowups> {
	// Typed as the schema enum: the find() filter types reject a plain string[].
	const statuses = Object.keys(FOLLOWUP_STATE) as ServerLogStatus[];
	const [rows, counts] = await Promise.all([
		ServerLogModel.find(
			{ actorId: userId, status: { $in: statuses } },
			{ createdAt: 1, explanation: 1, hostname: 1, message: 1, status: 1 }
		)
			.sort({ createdAt: -1 })
			.limit(FOLLOWUP_ROWS)
			.lean(),
		ServerLogModel.aggregate<{ _id: string; n: number }>([
			{ $match: { actorId: userId, status: { $in: statuses } } },
			{ $group: { _id: "$status", n: { $sum: 1 } } },
		]),
	]);
	const total: Record<StaffFollowupState, number> = {
		asked: 0,
		reviewed: 0,
		written: 0,
	};
	for (const row of counts) {
		const state = FOLLOWUP_STATE[row._id];
		if (state) {
			total[state] += row.n;
		}
	}
	return {
		counts: total,
		rows: rows.map((r) => ({
			createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : "",
			explanation: unescapeLegacyQuotes(r.explanation ?? ""),
			id: String(r._id),
			message: unescapeLegacyQuotes(r.message ?? ""),
			state: FOLLOWUP_STATE[r.status ?? ""] ?? "asked",
			status: r.status ?? "",
			where: r.hostname || "Website",
		})),
	};
}

/**
 * The Staff view of a current staff member's profile; null when the user
 * does not exist or is not staff. `root` adds the follow ups; the charts' days
 * and weeks are those of `timezone` (UTC without one).
 */
export async function staffProfileOf(
	userId: string,
	{
		now = new Date(),
		root = false,
		timezone,
	}: { now?: Date; root?: boolean; timezone?: string } = {}
): Promise<StaffProfileView | null> {
	const user = await findStaffMember(userId);
	if (!user) {
		return null;
	}
	const zone = chartZone(timezone);
	const [rows, weekly, counts, time, since, last, followups] =
		await Promise.all([
			sourceRows([user._id], now),
			weeklyXp(user._id, now, zone),
			actionCounts(user._id, now),
			serverTime(user.steamId, now, zone),
			staffSince(user),
			lastActionAt(user._id),
			root ? followupsOf(user._id) : Promise.resolve(undefined),
		]);
	const summary = summarize(user, rows);
	return {
		counts: { ...counts, serverHours: time.hours },
		...(followups ? { followups } : {}),
		lastActionAt: last,
		role: highestRole(user.role),
		serverHoursDaily: time.days,
		sources: summary.bySource,
		staffSince: since,
		summary,
		topServers: time.top,
		weekly,
	};
}
