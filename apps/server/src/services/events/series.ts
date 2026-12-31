// The dates of a repeating event when its schedule changes. A date that stays
// moves in place: it keeps its sign-ups, its feedback and whether it was
// cancelled (#4045). Only dates that no longer exist go, only new ones are made.
// The first date is the series itself: it keeps its id, its fee and its rewards,
// and what players answered goes with the day they answered for (#5958).
import {
	EventFeedbackModel,
	EventModel,
	EventRegistrationModel,
	type EventRepeatInterval,
	mongoose,
} from "@hype/db";

import type { EventLean } from "./access";
import { DAY_MS, generateOccurrences } from "./schedule";
import type { ObjectIdT, Session } from "./types";

interface EventDate {
	endAt: Date | null;
	startAt: Date;
}
interface HeldDate<Id> {
	_id: Id;
	startAt: Date;
}
interface Matched<Id> {
	added: EventDate[];
	gone: Id[];
	kept: (EventDate & { _id: Id })[];
}

/** What belongs to one date and not to the whole series. */
type DateState = Pick<
	EventLean,
	"deleted" | "remarks" | "removedAt" | "rsvpCounts"
>;
type StoredDate = DateState & HeldDate<ObjectIdT>;

/** A date that moves this far or more is another date of the series. */
const STEP_MS: Record<EventRepeatInterval, number> = {
	day: DAY_MS,
	month: 28 * DAY_MS,
	none: 0,
	week: 7 * DAY_MS,
	year: 365 * DAY_MS,
};

/**
 * Which stored date becomes which date of the new schedule: the one at the same
 * time, else the nearest one less than `step` away.
 */
export function matchDates<Id>(
	held: readonly HeldDate<Id>[],
	wanted: readonly EventDate[],
	step: number
): Matched<Id> {
	const open = new Map(wanted.map((d) => [d.startAt.getTime(), d]));
	const kept: (EventDate & { _id: Id })[] = [];
	const keep = (_id: Id, date: EventDate) => {
		kept.push({ _id, ...date });
		open.delete(date.startAt.getTime());
	};
	const others = held.filter(({ _id, startAt }) => {
		const same = open.get(startAt.getTime());
		if (same) {
			keep(_id, same);
		}
		return !same;
	});
	const gone: Id[] = [];
	for (const { _id, startAt } of others) {
		const away = (d: EventDate) =>
			Math.abs(d.startAt.getTime() - startAt.getTime());
		const [nearest] = [...open.values()].sort((a, b) => away(a) - away(b));
		if (nearest && away(nearest) < step) {
			keep(_id, nearest);
		} else {
			gone.push(_id);
		}
	}
	return { added: [...open.values()], gone, kept };
}

async function dropAnswers(ids: ObjectIdT[], session: Session) {
	const ofDates = { eventId: { $in: ids } };
	await EventRegistrationModel.deleteMany(ofDates, { session });
	await EventFeedbackModel.deleteMany(ofDates, { session });
}

async function dropDates(ids: ObjectIdT[], session: Session) {
	await dropAnswers(ids, session);
	await EventModel.deleteMany({ _id: { $in: ids } }, { session });
}

/** The sign-ups and the feedback of `from` are those of `to` from now on. */
async function moveAnswers(from: ObjectIdT, to: ObjectIdT, session: Session) {
	const ofDate = { eventId: from };
	const moved = { $set: { eventId: to } };
	await EventRegistrationModel.updateMany(ofDate, moved, { session });
	await EventFeedbackModel.updateMany(ofDate, moved, { session });
}

const stateOf = (date: DateState): DateState => ({
	deleted: date.deleted,
	remarks: date.remarks,
	removedAt: date.removedAt ?? null,
	rsvpCounts: date.rsvpCounts,
});

/** Nobody answered yet; `cancelled`: every date is, for this reason. */
const newState = (cancelled: DateState | null): DateState => ({
	deleted: cancelled !== null,
	remarks: cancelled?.remarks ?? "",
	removedAt: cancelled?.removedAt ?? null,
	rsvpCounts: { maybe: 0, no: 0, yes: 0 },
});

/** The row of a later date. */
function laterDate(
	root: EventLean,
	{ endAt, startAt }: EventDate,
	state: DateState
) {
	const { _id: _omit, ...rest } = root;
	return {
		...rest,
		...state,
		createdAt: undefined,
		endAt,
		// Only the root was paid for.
		feeGems: 0,
		feePaidBy: undefined,
		feeRefundedAt: undefined,
		legacyId: undefined,
		parentId: root._id,
		startAt,
		updatedAt: undefined,
		views: 0,
	};
}

/**
 * Whether the first event now stands on another day of the series, instead of
 * its own day at another time. The same moment as another date counts too: a
 * week is an hour shorter when the clocks go forward.
 */
function isOtherDay(
	was: Date,
	now: Date,
	held: readonly StoredDate[],
	later: readonly EventDate[],
	step: number
): boolean {
	const [from, to] = [was.getTime(), now.getTime()];
	return (
		from !== to &&
		(Math.abs(to - from) >= step ||
			held.some(({ startAt }) => startAt.getTime() === to) ||
			later.some(({ startAt }) => startAt.getTime() === from))
	);
}

/**
 * The first event stands on another day: it takes over what players answered
 * for that day, and its own answers go to the later date that has its old day.
 * With neither, it is the same event on a new day and keeps them. Returns what
 * is left to do for the later dates.
 */
async function moveFirst(
	root: EventLean,
	held: readonly StoredDate[],
	{ added, gone, kept }: Matched<ObjectIdT>,
	cancelled: DateState | null,
	session: Session
): Promise<Matched<ObjectIdT>> {
	const start = root.startAt.getTime();
	const own = kept.find(({ _id }) => _id.equals(root._id));
	const next = kept.find(({ startAt }) => startAt.getTime() === start);
	const source = held.find(({ _id }) => next?._id.equals(_id));
	if (own) {
		const _id = new mongoose.Types.ObjectId();
		const row = { ...laterDate(root, own, stateOf(root)), _id };
		await EventModel.insertMany([row], { session });
		await moveAnswers(root._id, _id, session);
	}
	if (source) {
		await dropAnswers([root._id], session);
		await moveAnswers(source._id, root._id, session);
	}
	if (own || source) {
		let state: Partial<DateState> = newState(cancelled);
		if (source) {
			// A series put on a day that was cancelled alone does take place.
			state =
				source.deleted && !root.deleted
					? { rsvpCounts: source.rsvpCounts }
					: stateOf(source);
		}
		await EventModel.updateOne({ _id: root._id }, { $set: state }, { session });
	}
	return {
		added: added.filter(({ startAt }) => startAt.getTime() !== start),
		gone: [
			...gone.filter((_id) => !_id.equals(root._id)),
			...(source ? [source._id] : []),
		],
		kept: kept.filter((date) => date !== own && date !== next),
	};
}

/**
 * Put the dates of a series on the schedule its first event has now; `before`
 * is that event until this change.
 */
export async function moveSeries(
	root: EventLean,
	before: Pick<EventLean, "repeatInterval" | "startAt">,
	session: Session
) {
	const held = await EventModel.find(
		{ parentId: root._id },
		{ deleted: 1, remarks: 1, removedAt: 1, rsvpCounts: 1, startAt: 1 }
	)
		.sort({ startAt: 1, _id: 1 })
		.session(session)
		.lean<StoredDate[]>();
	const later = generateOccurrences(root, root.repeatInterval, root.repeatEnd);
	const step =
		before.repeatInterval === root.repeatInterval
			? STEP_MS[root.repeatInterval]
			: 0;
	// A first date that was cancelled alone does not cancel the others.
	const cancelled = root.deleted && held.every((d) => d.deleted) ? root : null;
	const first = { _id: root._id, startAt: before.startAt };
	const now = { endAt: root.endAt ?? null, startAt: root.startAt };
	const { added, gone, kept } = isOtherDay(
		first.startAt,
		now.startAt,
		held,
		later,
		step
	)
		? await moveFirst(
				root,
				held,
				matchDates([first, ...held], [now, ...later], step),
				cancelled,
				session
			)
		: matchDates(held, later, step);
	if (gone.length > 0) {
		await dropDates(gone, session);
	}
	if (kept.length > 0) {
		await EventModel.bulkWrite(
			kept.map(({ _id, endAt, startAt }) => ({
				updateOne: {
					filter: { _id },
					update: { $set: { endAt, startAt } },
				},
			})),
			{ session }
		);
	}
	if (added.length > 0) {
		await EventModel.insertMany(
			added.map((date) => laterDate(root, date, newState(cancelled))),
			{ session }
		);
	}
}
