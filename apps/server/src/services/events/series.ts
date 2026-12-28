// The dates of a repeating event when its schedule changes. A date that stays
// moves in place: it keeps its sign-ups, its feedback and whether it was
// cancelled (#4045). Only dates that no longer exist go, only new ones are made.
import {
	EventFeedbackModel,
	EventModel,
	EventRegistrationModel,
	type EventRepeatInterval,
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
): { added: EventDate[]; gone: Id[]; kept: (EventDate & { _id: Id })[] } {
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

async function dropDates(ids: ObjectIdT[], session: Session) {
	const ofDates = { eventId: { $in: ids } };
	await EventRegistrationModel.deleteMany(ofDates, { session });
	await EventFeedbackModel.deleteMany(ofDates, { session });
	await EventModel.deleteMany({ _id: { $in: ids } }, { session });
}

/**
 * Put the dates of a series on the schedule its first event has now; `before`
 * is how often it repeated until this change.
 */
export async function moveSeries(
	root: EventLean,
	before: EventRepeatInterval,
	session: Session
) {
	const held = await EventModel.find(
		{ parentId: root._id },
		{ deleted: 1, startAt: 1 }
	)
		.sort({ startAt: 1, _id: 1 })
		.session(session)
		.lean<(HeldDate<ObjectIdT> & { deleted?: boolean })[]>();
	const { added, gone, kept } = matchDates(
		held,
		generateOccurrences(root, root.repeatInterval, root.repeatEnd),
		before === root.repeatInterval ? STEP_MS[before] : 0
	);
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
		// A first date that was cancelled alone does not cancel the others.
		const deleted = root.deleted && held.every((d) => d.deleted);
		const { _id: _omit, ...rest } = root;
		await EventModel.insertMany(
			added.map((date) => ({
				...rest,
				...date,
				createdAt: undefined,
				deleted,
				// Only the root was paid for.
				feeGems: 0,
				feePaidBy: undefined,
				feeRefundedAt: undefined,
				legacyId: undefined,
				parentId: root._id,
				remarks: deleted ? root.remarks : "",
				removedAt: deleted ? root.removedAt : undefined,
				rsvpCounts: { maybe: 0, no: 0, yes: 0 },
				updatedAt: undefined,
				views: 0,
			})),
			{ session }
		);
	}
}
