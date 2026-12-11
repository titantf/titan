// Staff tools of the event page: numbers per stage, the schedule editor and
// the minimum (root), the grinch list with "lift ban" (admin), cancel (root).
// Every change writes its own staff log row inside the same transaction.
import type { PageResult } from "@hype/contracts/pagination";
import type { SantaScheduleKey } from "@hype/contracts/secret-santa";
import type {
	SantaGrinchRow,
	SantaNumbers,
	SantaStaffOverview,
} from "@hype/contracts/secret-santa-staff";
import {
	SecretSantaBanModel,
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
} from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { loadProfileCards } from "../core/user-cards";
import { cancelEvent } from "./cancel";
import type { EventDoc, ObjectId } from "./common";
import { SANTA_MIN_ITEM_VALUE_CAP, SantaError } from "./common";
import type { ScheduleDates } from "./schedule";
import {
	createEvent,
	currentEvent,
	describeChanges,
	editableKeys,
	planScheduleEdit,
} from "./schedule";
import { eventView } from "./views";

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

async function numbersOf(eventId: ObjectId): Promise<SantaNumbers> {
	const [entries, parcels] = await Promise.all([
		SecretSantaEntryModel.aggregate<{ _id: string; n: number }>([
			{ $match: { eventId } },
			{ $group: { _id: "$state", n: { $sum: 1 } } },
		]),
		SecretSantaParcelModel.aggregate<{ _id: string; n: number }>([
			{ $match: { eventId } },
			{ $group: { _id: "$state", n: { $sum: 1 } } },
		]),
	]);
	const entry = new Map(entries.map((r) => [r._id, r.n]));
	const parcel = new Map(parcels.map((r) => [r._id, r.n]));
	const of = (map: Map<string, number>, ...keys: string[]) =>
		keys.reduce((sum, key) => sum + (map.get(key) ?? 0), 0);
	return {
		confirmed: of(entry, "confirmed", "matched", "grinch", "solo"),
		dropped: of(entry, "dropped"),
		grinches: of(entry, "grinch"),
		joined: of(
			entry,
			"joined",
			"confirmed",
			"dropped",
			"matched",
			"grinch",
			"solo"
		),
		matched: of(entry, "matched", "grinch", "solo"),
		opened: of(parcel, "opened"),
		returned: of(parcel, "returned"),
		wrapped: of(parcel, "wrapped"),
	};
}

export async function staffOverview(now: Date): Promise<SantaStaffOverview> {
	const event = await currentEvent(now);
	if (!event) {
		return { editable: [], event: null, numbers: null, seed: null };
	}
	const [view, numbers] = await Promise.all([
		eventView(event, now),
		numbersOf(event._id),
	]);
	return {
		editable: editableKeys(event, now),
		event: view,
		numbers,
		seed: event.matchedAt ? (event.seed ?? null) : null,
	};
}

async function eventForEdit(now: Date): Promise<EventDoc> {
	const event = await currentEvent(now);
	if (!event) {
		throw new SantaError(404, "NO_EVENT", "There is no event to edit.");
	}
	return event;
}

/** Root creates the event of a year (default schedule unless times are given). */
export async function staffCreateEvent(
	actor: StaffActor,
	year: number,
	schedule: Partial<ScheduleDates>,
	reason: string
): Promise<void> {
	const event = await createEvent(year, { schedule });
	if (!event) {
		throw new SantaError(
			409,
			"EVENT_EXISTS",
			`Secret Santa ${year} already exists.`
		);
	}
	await logStaffAction(actor, `created Secret Santa ${year} (${reason})`);
}

/** Root edits stage times that have not passed; the order must hold. */
export async function staffEditSchedule(
	actor: StaffActor,
	patch: Partial<Record<SantaScheduleKey, Date>>,
	reason: string,
	now: Date
): Promise<void> {
	const event = await eventForEdit(now);
	const { changes, next } = planScheduleEdit(event, patch, now);
	if (changes.length === 0) {
		return;
	}
	await withTransaction(async (session) => {
		// Only if nobody changed the schedule in between (compare every old value).
		const guard = Object.fromEntries(changes.map((c) => [c.key, c.from]));
		const updated = await SecretSantaEventModel.updateOne(
			{ _id: event._id, status: "active", ...guard },
			{ $set: next },
			{ session }
		);
		if (updated.modifiedCount !== 1) {
			throw new SantaError(
				409,
				"SCHEDULE_CHANGED",
				"The schedule changed while you were editing. Reload and try again."
			);
		}
		await logStaffAction(
			actor,
			`changed the Secret Santa ${event.year} schedule: ${describeChanges(changes)} (${reason})`,
			{ session }
		);
	});
}

/**
 * Root changes the per-item minimum. Freely until sign-ups close; after that
 * players have confirmed the rules, so it can only go down, and not at all
 * once gift submissions are closed.
 */
export async function staffSetMinimum(
	actor: StaffActor,
	cents: number,
	reason: string,
	now: Date
): Promise<void> {
	if (
		!Number.isSafeInteger(cents) ||
		cents < 0 ||
		cents > SANTA_MIN_ITEM_VALUE_CAP
	) {
		throw new SantaError(400, "INVALID_AMOUNT", "Enter a valid minimum.");
	}
	const event = await eventForEdit(now);
	if (
		event.status === "cancelled" ||
		now.getTime() >= event.giftDeadlineAt.getTime()
	) {
		throw new SantaError(
			409,
			"GIFT_CLOSED",
			"Gift submissions are closed. The minimum can no longer change."
		);
	}
	if (
		now.getTime() >= event.signupClosesAt.getTime() &&
		cents > event.minItemValueCents
	) {
		throw new SantaError(
			409,
			"MINIMUM_ONLY_DOWN",
			"Sign-ups are closed: the minimum can only be lowered now."
		);
	}
	await withTransaction(async (session) => {
		const updated = await SecretSantaEventModel.updateOne(
			{
				_id: event._id,
				minItemValueCents: event.minItemValueCents,
				status: "active",
			},
			{ $set: { minItemValueCents: cents } },
			{ session }
		);
		if (updated.matchedCount !== 1) {
			throw new SantaError(
				409,
				"SCHEDULE_CHANGED",
				"The minimum changed while you were editing. Reload and try again."
			);
		}
		await logStaffAction(
			actor,
			`changed the Secret Santa ${event.year} item minimum: ${dollars(event.minItemValueCents)} → ${dollars(cents)} (${reason})`,
			{ session }
		);
	});
}

/** Players banned for giving nothing, newest first. */
export async function listGrinches(page: {
	limit: number;
	page: number;
	skip: number;
}): Promise<PageResult<SantaGrinchRow>> {
	const [rows, total] = await Promise.all([
		SecretSantaBanModel.find({})
			.sort({ createdAt: -1, _id: -1 })
			.skip(page.skip)
			.limit(page.limit)
			.lean(),
		SecretSantaBanModel.countDocuments({}),
	]);
	const cards = await loadProfileCards(rows.map((r) => r.userId));
	return pageResult(
		rows.map((r) => ({
			id: String(r._id),
			liftedAt: r.liftedAt ? r.liftedAt.toISOString() : null,
			liftReason: r.liftReason ?? null,
			name: cards.get(String(r.userId))?.name || "A player",
			steamId: r.steamId,
			until: r.expiresAt.toISOString(),
			year: r.year,
		})),
		total,
		page
	);
}

/** Admin lifts a Secret Santa ban (the player may join future events again). */
export async function liftBan(
	actor: StaffActor,
	banId: string,
	reason: string,
	now: Date
): Promise<void> {
	await withTransaction(async (session) => {
		const ban = await SecretSantaBanModel.findOneAndUpdate(
			{ _id: banId, liftedAt: null },
			{ $set: { liftedAt: now, liftedById: actor.id, liftReason: reason } },
			{ returnDocument: "after", session }
		).lean();
		if (!ban) {
			throw new SantaError(
				404,
				"BAN_NOT_FOUND",
				"This ban does not exist or was already lifted."
			);
		}
		await logStaffAction(
			actor,
			`lifted the Secret Santa ban of ${ban.steamId} from the ${ban.year} event (${reason})`,
			{ session }
		);
	});
}

/** Root cancels the event: every wrapped parcel goes back to its giver. */
export async function staffCancel(
	actor: StaffActor,
	reason: string,
	now: Date
): Promise<{ returned: number }> {
	const event = await eventForEdit(now);
	if (event.status === "cancelled") {
		throw new SantaError(409, "EVENT_CANCELLED", "This event was cancelled.");
	}
	const { cancelled, returned } = await cancelEvent(event._id, reason, now, {
		beforeCommit: async (session) => {
			await logStaffAction(
				actor,
				`cancelled Secret Santa ${event.year}; every wrapped gift returns to its giver (${reason})`,
				{ session }
			);
		},
		cancelledById: String(actor.id),
	});
	if (!cancelled) {
		throw new SantaError(
			409,
			"TOO_LATE",
			"Parcels can already be opened, so the event can no longer be cancelled."
		);
	}
	return { returned };
}
