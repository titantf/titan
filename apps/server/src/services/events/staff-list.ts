// Staff events list (GET /api/events/admin): single events and series roots by
// review state and time, with what one row of the staff console needs. A
// series is one row: it waits, is upcoming or is removed by all of its dates,
// not by the first one, which may be cancelled alone (#4319).

import {
	STAFF_EVENT_DEFAULT_SORT,
	type StaffEventCounts,
	type StaffEventHost,
	type StaffEventList,
	type StaffEventRow,
	type StaffEventSeries,
	type StaffEventSort,
	type StaffEventState,
	type StaffEventStatus,
} from "@hype/contracts/staff-events-news";
import { EventModel } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { type PageParams, pageResult } from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";

import {
	type Actor,
	canEdit,
	canRemoveAsStaff,
	type EventLean,
	hostRoles,
	isHost,
	type PublicProfile,
	profilesFor,
} from "./access";
import { DAY_MS, effectiveEnd, isAllDay, isLive } from "./schedule";
import { rootsWithDates, waitingFilter } from "./series-review";
import type { ObjectIdT } from "./types";

/** `auto`: the review queue when it has events, otherwise what is coming up. */
export type StaffListStatus = StaffEventStatus | "auto";

type Filter = Record<string, unknown>;

/** Mongo clauses for "has not ended at `now`" (mirrors `effectiveEnd`). */
const notEnded = (now: Date): Filter[] => [
	{ endAt: { $gte: now } },
	{ startAt: { $gte: now } },
	// All-day events (end == start) cover 24 hours from their start.
	{
		$expr: { $eq: ["$endAt", "$startAt"] },
		startAt: { $gte: new Date(now.getTime() - DAY_MS) },
	},
];

/** The roots of each status, by every date of a series that still stands. */
async function statusFilters(
	now: Date
): Promise<Record<StaffEventStatus, Filter>> {
	const [standingRoots, aheadRoots, waiting] = await Promise.all([
		rootsWithDates(),
		rootsWithDates({ $or: notEnded(now) }),
		waitingFilter(),
	]);
	const standing = {
		$or: [{ deleted: false }, { _id: { $in: standingRoots } }],
	};
	const ahead = {
		$or: [{ $or: notEnded(now), deleted: false }, { _id: { $in: aheadRoots } }],
	};
	return {
		all: {},
		deleted: { $nor: [standing] },
		past: { $and: [standing], $nor: [waiting, ahead] },
		pending: waiting,
		upcoming: { $and: [standing, ahead], $nor: [waiting] },
	};
}

/**
 * The orders, as ordered pairs (the order of the keys matters). Every query
 * has `parentId: null`, so each order has an index that starts with parentId
 * (packages/db/src/models/events.ts).
 */
const SORT: Record<StaffEventSort, [string, 1 | -1][]> = {
	// Most "going" RSVPs first; ties by what starts first.
	going: [
		["rsvpCounts.yes", -1],
		["startAt", 1],
		["_id", 1],
	],
	latest: [
		["startAt", -1],
		["_id", -1],
	],
	// Newest submitted first (ids grow with time).
	newest: [["_id", -1]],
	soonest: [
		["startAt", 1],
		["_id", 1],
	],
};

export interface StaffEventQuery {
	/** Only events hosted by this user id. */
	host?: string;
	/** Title search (literal, case-insensitive). */
	q?: string;
	/** Only repeating events. */
	series?: boolean;
	/** Left out: the default order of the status. */
	sort?: StaffEventSort;
	status: StaffListStatus;
}

type NextDate = Pick<EventLean, "_id" | "startAt"> & { endAt?: Date | null };

interface SeriesInfo {
	children: number;
	/** Children that have not ended and are not removed. */
	childrenAhead: number;
	firstChildAhead: NextDate | null;
	/** Children that are not removed, and those of them that wait for review. */
	standing: number;
	waiting: number;
}

async function seriesInfo(
	roots: EventLean[],
	now: Date
): Promise<Map<string, SeriesInfo>> {
	const rootIds = roots
		.filter((e) => e.repeatInterval !== "none")
		.map((e) => e._id);
	const info = new Map<string, SeriesInfo>();
	if (rootIds.length === 0) {
		return info;
	}
	const [totals, ahead] = await Promise.all([
		EventModel.aggregate<{
			_id: ObjectIdT;
			n: number;
			standing: number;
			waiting: number;
		}>([
			{ $match: { parentId: { $in: rootIds } } },
			{
				$group: {
					_id: "$parentId",
					n: { $sum: 1 },
					standing: { $sum: { $cond: ["$deleted", 0, 1] } },
					waiting: {
						$sum: {
							$cond: [{ $and: ["$pending", { $not: ["$deleted"] }] }, 1, 0],
						},
					},
				},
			},
		]),
		EventModel.aggregate<{
			_id: ObjectIdT;
			endAt: Date | null;
			id: ObjectIdT;
			n: number;
			startAt: Date;
		}>([
			{
				$match: {
					$or: notEnded(now),
					deleted: false,
					parentId: { $in: rootIds },
				},
			},
			{ $sort: { startAt: 1 } },
			{
				$group: {
					_id: "$parentId",
					endAt: { $first: "$endAt" },
					id: { $first: "$_id" },
					n: { $sum: 1 },
					startAt: { $first: "$startAt" },
				},
			},
		]),
	]);
	for (const id of rootIds) {
		info.set(String(id), {
			children: 0,
			childrenAhead: 0,
			firstChildAhead: null,
			standing: 0,
			waiting: 0,
		});
	}
	for (const t of totals) {
		const entry = info.get(String(t._id));
		if (entry) {
			entry.children = t.n;
			entry.standing = t.standing;
			entry.waiting = t.waiting;
		}
	}
	for (const a of ahead) {
		const entry = info.get(String(a._id));
		if (entry) {
			entry.childrenAhead = a.n;
			entry.firstChildAhead = {
				_id: a.id,
				endAt: a.endAt ?? null,
				startAt: a.startAt,
			};
		}
	}
	return info;
}

/** Whether the event is removed or waits for review, by every date of a series. */
function reviewOf(e: EventLean, info: SeriesInfo | undefined) {
	const deleted = e.deleted && !info?.standing;
	const waits = (e.pending && !e.deleted) || !!info?.waiting;
	return { deleted, pending: deleted ? e.pending : waits };
}

function stateOf(
	e: EventLean,
	{ deleted, pending }: { deleted: boolean; pending: boolean },
	next: NextDate | null,
	now: Date
): StaffEventState {
	if (deleted) {
		return "removed";
	}
	if (pending) {
		return "pending";
	}
	// For a series the date that matters is the next one that has not ended.
	const current = next ?? e;
	if (!next && e.deleted) {
		return "past";
	}
	if (isLive(current, now)) {
		return "live";
	}
	return effectiveEnd(current).getTime() >= now.getTime() ? "upcoming" : "past";
}

/** A repeating event's series block and the date it shows next (none for a one-off). */
function seriesOf(
	e: EventLean,
	info: SeriesInfo | undefined,
	now: Date
): { next: NextDate | null; series: StaffEventSeries | null } {
	if (!info || e.repeatInterval === "none") {
		return { next: null, series: null };
	}
	const rootAhead = !e.deleted && effectiveEnd(e).getTime() >= now.getTime();
	const next = rootAhead ? e : info.firstChildAhead;
	return {
		next,
		series: {
			dates: info.children + 1,
			firstCancelled: e.deleted,
			interval: e.repeatInterval,
			next: next
				? {
						endAt: next.endAt ? next.endAt.toISOString() : null,
						id: String(next._id),
						startAt: next.startAt.toISOString(),
					}
				: null,
			upcoming: info.childrenAhead + (rootAhead ? 1 : 0),
		},
	};
}

/** The host block of a row (the stored Steam id when the profile is gone). */
function hostOf(
	e: EventLean,
	hostId: string,
	host: PublicProfile | undefined
): StaffEventRow["host"] {
	return {
		avatar: host?.avatar ?? "",
		id: hostId,
		name: host?.name || e.hostSteamId || "Unknown player",
		steamId: host?.steamId ?? e.hostSteamId ?? "",
	};
}

function toRow(
	e: EventLean,
	ctx: {
		now: Date;
		profiles: Map<string, PublicProfile>;
		roles: Map<string, string | null>;
		series: Map<string, SeriesInfo>;
		viewer: Actor;
	}
): StaffEventRow {
	const { now, profiles, roles, viewer } = ctx;
	const info = ctx.series.get(String(e._id));
	const { next, series } = seriesOf(e, info, now);
	const review = reviewOf(e, info);
	const hostId = e.hostId ? String(e.hostId) : null;
	const reviewerId = e.reviewedBy ? String(e.reviewedBy) : null;
	return {
		allDay: isAllDay(e),
		banner: e.banner,
		canEdit: canEdit(viewer, e),
		canRemove:
			!review.deleted &&
			(isHost(viewer, e) ||
				canRemoveAsStaff(viewer, hostId ? { role: roles.get(hostId) } : null)),
		counts: {
			maybe: e.rsvpCounts.maybe,
			no: e.rsvpCounts.no,
			yes: e.rsvpCounts.yes,
		},
		createdAt: createdIsoOf(e),
		deleted: review.deleted,
		endAt: e.endAt ? e.endAt.toISOString() : null,
		host: hostId ? hostOf(e, hostId, profiles.get(hostId)) : null,
		id: String(e._id),
		pending: review.pending,
		remarks: e.remarks,
		reviewedAt: e.reviewedAt ? e.reviewedAt.toISOString() : null,
		reviewedBy: reviewerId
			? {
					id: reviewerId,
					name: profiles.get(reviewerId)?.name || "Staff",
				}
			: null,
		series,
		startAt: e.startAt.toISOString(),
		state: stateOf(e, review, next, now),
		title: e.title,
	};
}

/** The host the list is narrowed to, by name; a gone account keeps its id. */
function hostFilterOf(
	host: string | undefined,
	profiles: Map<string, PublicProfile>
): StaffEventHost | null {
	if (!host) {
		return null;
	}
	const profile = profiles.get(host);
	return {
		avatar: profile?.avatar ?? "",
		id: host,
		name: profile?.name || "Unknown player",
		steamId: profile?.steamId ?? "",
	};
}

/**
 * The staff list: root events of one status, searched by title, narrowed to
 * series or to one host, in the asked order, with counts per status under the
 * same search and filters.
 */
export async function staffEvents(
	viewer: Actor,
	{ host, q, series: seriesOnly, sort, status }: StaffEventQuery,
	page: PageParams,
	now = new Date()
): Promise<StaffEventList> {
	const base: Filter = {
		parentId: null,
		...(q ? { title: { $options: "i", $regex: escapeRegex(q) } } : {}),
		...(seriesOnly ? { repeatInterval: { $ne: "none" } } : {}),
		...(host ? { hostId: host } : {}),
	};
	const filters = await statusFilters(now);
	const count = (which: StaffEventStatus) =>
		EventModel.countDocuments({ ...base, ...filters[which] });
	const [all, deleted, past, pending, upcoming] = await Promise.all([
		count("all"),
		count("deleted"),
		count("past"),
		count("pending"),
		count("upcoming"),
	]);
	const counts: StaffEventCounts = { all, deleted, past, pending, upcoming };
	let listed: StaffEventStatus;
	if (status === "auto") {
		listed = pending > 0 ? "pending" : "upcoming";
	} else {
		listed = status;
	}
	const order = sort ?? STAFF_EVENT_DEFAULT_SORT[listed];
	const events = await EventModel.find({ ...base, ...filters[listed] })
		.sort(SORT[order])
		.skip(page.skip)
		.limit(page.limit)
		.lean<EventLean[]>();
	const [profiles, roles, series] = await Promise.all([
		profilesFor([host, ...events.flatMap((e) => [e.hostId, e.reviewedBy])]),
		hostRoles(events.map((e) => e.hostId)),
		seriesInfo(events, now),
	]);
	const ctx = { now, profiles, roles, series, viewer };
	return {
		...pageResult(
			events.map((e) => toRow(e, ctx)),
			counts[listed],
			page
		),
		counts,
		host: hostFilterOf(host, profiles),
		sort: order,
		status: listed,
	};
}
