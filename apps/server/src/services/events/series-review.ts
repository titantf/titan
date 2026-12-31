// The dates of a series can differ: the host cancels one, staff restore one.
// So a series waits for review, stands or is gone by all of its dates, never
// by the first one alone (#4319). A single event is a series of one date.
import { EventModel } from "@hype/db";

import { type Actor, canEdit, type EventLean } from "./access";
import type { ObjectIdT, Session } from "./types";

type Filter = Record<string, unknown>;

/** Every date of the series of `rootId`, the first one included. */
export const datesOf = (rootId: ObjectIdT) => ({
	$or: [{ _id: rootId }, { parentId: rootId }],
});

/**
 * The date a decision on `event` is about: itself while it waits, else the
 * next date of its series that waits, else one that stands. The event itself
 * when every date is removed.
 */
export async function dateInReview(
	event: EventLean,
	session: Session | null = null
): Promise<EventLean> {
	if (event.pending && !event.deleted) {
		return event;
	}
	const date = await EventModel.findOne({
		...datesOf(event.parentId ?? event._id),
		deleted: false,
	})
		.sort({ pending: -1, startAt: 1 })
		.session(session)
		.lean<EventLean>();
	return date ?? event;
}

/**
 * Whether `actor` may edit the series of `root`. A co-host may while one of its
 * dates stands, also when the first one is cancelled (#6097).
 */
export const canEditSeries = async (
	actor: Actor,
	root: EventLean,
	session: Session | null = null
): Promise<boolean> =>
	canEdit(actor, root) || canEdit(actor, await dateInReview(root, session));

/**
 * The dates that went in the last removal of a series. Dates removed before
 * the time was kept (#4319) have none: they come back together.
 */
export async function lastRemoved(rootId: ObjectIdT, session: Session) {
	const removed = { ...datesOf(rootId), deleted: true };
	const last = await EventModel.findOne(
		{ ...removed, removedAt: { $ne: null } },
		{ removedAt: 1 }
	)
		.sort({ removedAt: -1 })
		.session(session)
		.lean<Pick<EventLean, "removedAt">>();
	return last?.removedAt ? { ...removed, removedAt: last.removedAt } : removed;
}

/**
 * Whether staff ever approved or restored a date of the series: a reviewed
 * date that stands, or one its host cancelled after the review. A rejected
 * date is reviewed in the same moment it goes.
 */
export async function wasApproved(
	rootId: ObjectIdT,
	session: Session
): Promise<boolean> {
	const dates = await EventModel.find(
		{ ...datesOf(rootId), reviewedAt: { $ne: null } },
		{ deleted: 1, removedAt: 1, reviewedAt: 1 }
	)
		.session(session)
		.lean<Pick<EventLean, "deleted" | "removedAt" | "reviewedAt">[]>();
	return dates.some(
		({ deleted, removedAt, reviewedAt }) =>
			!deleted ||
			(removedAt && reviewedAt && removedAt.getTime() > reviewedAt.getTime())
	);
}

/** Roots of series with a later date that stands and matches `filter`. */
export async function rootsWithDates(
	filter: Filter = {}
): Promise<ObjectIdT[]> {
	const ids = await EventModel.distinct("parentId", {
		...filter,
		deleted: false,
		parentId: { $ne: null },
	});
	return ids.filter(Boolean) as unknown as ObjectIdT[];
}

/** Matches the roots that wait for review with at least one date. */
export async function waitingFilter(): Promise<Filter> {
	const roots = await rootsWithDates({ pending: true });
	return {
		$or: [{ deleted: false, pending: true }, { _id: { $in: roots } }],
	};
}

/** How many events and series wait for review. */
export async function countWaitingEvents(): Promise<number> {
	return await EventModel.countDocuments({
		...(await waitingFilter()),
		parentId: null,
	});
}
