// The event's schedule is data (SecretSantaEvent), created each year with
// the default times (staff can move them). This file reads it, says which stage `now` is in, and checks staff edits.
import {
	defaultSantaSchedule,
	SANTA_SCHEDULE_KEYS,
	SANTA_SCHEDULE_LABELS,
	type SantaSchedule,
	type SantaScheduleKey,
	type SantaStage,
	santaStageAt,
} from "@hype/contracts/secret-santa";
import { SecretSantaEventModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import {
	type EventDoc,
	SANTA_MIN_ITEM_VALUE_CENTS,
	SantaError,
	type Session,
	utcLabel,
} from "./common";

/** Two neighbouring stage times must be at least this far apart. */
export const SANTA_MIN_STAGE_GAP_MS = 3_600_000;
/** How long after the last boundary the page still shows the finished event. */
const AFTER_DONE_MS = 30 * 24 * 3_600_000;

export type ScheduleDates = Record<SantaScheduleKey, Date>;

export const scheduleDates = (event: EventDoc): ScheduleDates => ({
	deliverAt: event.deliverAt,
	opensAt: event.opensAt,
	signupClosesAt: event.signupClosesAt,
	signupOpensAt: event.signupOpensAt,
});

export function scheduleOf(event: EventDoc): SantaSchedule {
	const dates = scheduleDates(event);
	const out = {} as SantaSchedule;
	for (const key of SANTA_SCHEDULE_KEYS) {
		out[key] = dates[key].toISOString();
	}
	return out;
}

export const stageOf = (event: EventDoc, now: Date): SantaStage =>
	event.status === "cancelled"
		? "cancelled"
		: santaStageAt(scheduleOf(event), now.getTime());

/** Stage times must stay in order, an hour apart at least. */
export function assertScheduleOrder(dates: ScheduleDates): void {
	for (let i = 1; i < SANTA_SCHEDULE_KEYS.length; i += 1) {
		const prev = SANTA_SCHEDULE_KEYS[i - 1] as SantaScheduleKey;
		const key = SANTA_SCHEDULE_KEYS[i] as SantaScheduleKey;
		if (dates[key].getTime() - dates[prev].getTime() < SANTA_MIN_STAGE_GAP_MS) {
			throw new SantaError(
				400,
				"SCHEDULE_ORDER",
				`"${SANTA_SCHEDULE_LABELS[key]}" must be at least 1 hour after "${SANTA_SCHEDULE_LABELS[prev]}".`,
				{ after: prev, key }
			);
		}
	}
}

/** Times staff can still change: the ones that have not passed. */
export const editableKeys = (event: EventDoc, now: Date): SantaScheduleKey[] =>
	event.status === "cancelled"
		? []
		: SANTA_SCHEDULE_KEYS.filter(
				(key) => scheduleDates(event)[key].getTime() > now.getTime()
			);

export interface ScheduleChange {
	from: Date;
	key: SantaScheduleKey;
	to: Date;
}

/**
 * Apply a staff edit. A time can be changed until it has passed (its stage
 * began), only to a moment that is still ahead, and the order must hold.
 */
export function planScheduleEdit(
	event: EventDoc,
	patch: Partial<Record<SantaScheduleKey, Date>>,
	now: Date
): { changes: ScheduleChange[]; next: ScheduleDates } {
	if (event.status === "cancelled") {
		throw new SantaError(409, "EVENT_CANCELLED", "This event was cancelled.");
	}
	const next = scheduleDates(event);
	const changes: ScheduleChange[] = [];
	for (const key of SANTA_SCHEDULE_KEYS) {
		const to = patch[key];
		if (!to || to.getTime() === next[key].getTime()) {
			continue;
		}
		if (next[key].getTime() <= now.getTime()) {
			throw new SantaError(
				409,
				"STAGE_STARTED",
				`"${SANTA_SCHEDULE_LABELS[key]}" has already passed and cannot be changed.`,
				{ key }
			);
		}
		if (to.getTime() <= now.getTime()) {
			throw new SantaError(
				400,
				"STAGE_IN_PAST",
				`"${SANTA_SCHEDULE_LABELS[key]}" must be in the future.`,
				{ key }
			);
		}
		changes.push({ from: next[key], key, to });
		next[key] = to;
	}
	assertScheduleOrder(next);
	return { changes, next };
}

export const describeChanges = (changes: ScheduleChange[]): string =>
	changes
		.map(
			(c) =>
				`${SANTA_SCHEDULE_LABELS[c.key]}: ${utcLabel(c.from)} → ${utcLabel(c.to)}`
		)
		.join("; ");

/* ------------------------------ event lookup ------------------------------ */

/**
 * The event the page and the jobs work on: the oldest one that is running or
 * finished less than 30 days ago. Next year's event, created early, only takes
 * over once this year's parcels are all delivered and the gallery has closed.
 */
export async function currentEvent(
	now: Date,
	session?: Session | null
): Promise<EventDoc | null> {
	return await SecretSantaEventModel.findOne(
		{ deliverAt: { $gt: new Date(now.getTime() - AFTER_DONE_MS) } },
		null,
		session ? { session } : {}
	)
		.sort({ year: 1 })
		.lean<EventDoc>();
}

/**
 * The events that may still hold wrapped parcels: past `deliverAt` and not
 * marked as delivered, or cancelled. However old: a gift that could not be
 * delivered is tried again also after its event left the page.
 */
export async function unsettledEvents(now: Date): Promise<EventDoc[]> {
	return await SecretSantaEventModel.find({
		$or: [
			{
				deliverAt: { $lte: now },
				deliveredAt: null,
				finalizedAt: { $ne: null },
				status: "active",
			},
			{ status: "cancelled" },
		],
	})
		.sort({ year: 1 })
		.lean<EventDoc[]>();
}

export async function requireEvent(
	now: Date,
	session?: Session | null
): Promise<EventDoc> {
	const event = await currentEvent(now, session);
	if (!event) {
		throw new SantaError(
			404,
			"NO_EVENT",
			"There is no Secret Santa event right now."
		);
	}
	if (event.status === "cancelled") {
		throw new SantaError(409, "EVENT_CANCELLED", "This event was cancelled.");
	}
	return event;
}

const datesFrom = (schedule: SantaSchedule): ScheduleDates => {
	const out = {} as ScheduleDates;
	for (const key of SANTA_SCHEDULE_KEYS) {
		out[key] = new Date(schedule[key]);
	}
	return out;
};

/** Insert the event of `year` (default schedule unless given). Null when it exists. */
export async function createEvent(
	year: number,
	{
		minItemValueCents = SANTA_MIN_ITEM_VALUE_CENTS,
		schedule,
	}: { minItemValueCents?: number; schedule?: Partial<ScheduleDates> } = {}
): Promise<EventDoc | null> {
	const dates = { ...datesFrom(defaultSantaSchedule(year)), ...schedule };
	assertScheduleOrder(dates);
	try {
		const doc = await SecretSantaEventModel.create({
			...dates,
			minItemValueCents,
			year,
		});
		return doc.toObject() as unknown as EventDoc;
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return null;
		}
		throw error;
	}
}

/**
 * The event runs itself every year: from 1 Dec until joining closes, create
 * the event of `now`'s year with the default schedule when it is missing.
 */
export async function ensureEvent(now: Date): Promise<boolean> {
	const year = now.getUTCFullYear();
	const defaults = defaultSantaSchedule(year);
	const t = now.getTime();
	if (
		t < Date.parse(defaults.signupOpensAt) ||
		t >= Date.parse(defaults.signupClosesAt)
	) {
		return false;
	}
	if (await SecretSantaEventModel.exists({ year })) {
		return false;
	}
	return (await createEvent(year)) !== null;
}
