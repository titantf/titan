// The gem fee of a new event (#396). Admins set it on /admin/events; the
// default of `@hype/contracts/event-fee-limits` applies until they save it.
// Players pay in the transaction that creates the event, staff do not pay.
// When staff reject an event that waits for review, whoever paid gets
// everything back, once. An event the host deletes, or one that was approved,
// is not refunded.
import type {
	EventFeeInput,
	EventFeeSettings,
} from "@hype/contracts/event-fee";
import { EVENT_FEE_DEFAULT } from "@hype/contracts/event-fee-limits";
import {
	EVENT_FEE_SETTINGS_KEY,
	EventFeeSettingsModel,
	EventModel,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit, debit, getBalances } from "@hype/db/lib/wallet";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { collectDebt } from "../tradebot/collect-debt";
import { type Actor, EventError, type EventLean, isStaff } from "./access";
import type { ObjectIdT, Session } from "./types";

const { ObjectId } = mongoose.Types;

/* -------------------------------- setting --------------------------------- */

interface FeeRow {
	gems: number;
	updatedAt?: Date | null;
}

async function readRow(session?: Session): Promise<FeeRow | null> {
	return await EventFeeSettingsModel.findOne({ key: EVENT_FEE_SETTINGS_KEY })
		.session(session ?? null)
		.lean<FeeRow>();
}

const gemsOf = (row: FeeRow | null) => row?.gems ?? EVENT_FEE_DEFAULT;

/** What `actor` pays for a new event now: nothing for staff, or when it is off. */
export async function eventFeeFor(
	actor: Actor,
	session?: Session
): Promise<number> {
	return isStaff(actor) ? 0 : gemsOf(await readRow(session));
}

/** GET /api/events/admin/fee */
export async function getEventFeeSettings(): Promise<EventFeeSettings> {
	const row = await readRow();
	return {
		gems: gemsOf(row),
		updatedAt: row?.updatedAt?.toISOString() ?? null,
	};
}

/** PUT /api/events/admin/fee (admin and up, logged with the reason). */
export async function saveEventFeeSettings(
	actor: StaffActor,
	{ gems, reason }: EventFeeInput
): Promise<EventFeeSettings> {
	await withTransaction(async (session) => {
		const before = gemsOf(await readRow(session));
		await EventFeeSettingsModel.updateOne(
			{ key: EVENT_FEE_SETTINGS_KEY },
			{ $set: { gems, updatedBy: actor.id } },
			{ session, upsert: true }
		);
		await logStaffAction(
			actor,
			`changed the event fee (${before} -> ${gems} gems): ${reason}`,
			{ session }
		);
	});
	return await getEventFeeSettings();
}

/* ---------------------------- charge and refund --------------------------- */

const ref = (eventId: ObjectIdT) => ({ id: eventId, type: "Event" });

/**
 * Takes the fee of a new event, in the transaction that creates it, and
 * returns the fields to store on the event. `shown` is the price the player
 * saw: any other price is refused, never charged.
 */
export async function chargeEventFee(
	actor: Actor,
	shown: number | undefined,
	eventId: ObjectIdT,
	session: Session
): Promise<{ feeGems?: number; feePaidBy?: ObjectIdT }> {
	if (isStaff(actor)) {
		return {};
	}
	const gems = await eventFeeFor(actor, session);
	if (gems !== (shown ?? 0)) {
		throw new EventError(
			"PRICE_CHANGED",
			"The price of an event has changed. Check the new price and try again."
		);
	}
	if (gems === 0) {
		return {};
	}
	await debit(actor.userId, "gems", gems, {
		reason: "event.create",
		ref: ref(eventId),
		session,
	});
	return { feeGems: gems, feePaidBy: new ObjectId(actor.userId) };
}

export interface FeeRefund {
	/** How many of the gems paid what the player still owed. */
	debtPaid: number;
	gems: number;
}

export const NO_REFUND: FeeRefund = { debtPaid: 0, gems: 0 };

/**
 * Gives the fee of a rejected event back to whoever paid it. Returns the gems
 * that went back: 0 when nothing was paid, when it was refunded before, or
 * when the account that paid is gone.
 */
export async function refundEventFee(
	event: Pick<EventLean, "_id" | "feeGems" | "feePaidBy">,
	session: Session
): Promise<FeeRefund> {
	const { _id, feeGems, feePaidBy } = event;
	if (!(feeGems && feePaidBy)) {
		return NO_REFUND;
	}
	const claimed = await EventModel.updateOne(
		{ _id, feeRefundedAt: null },
		{ $set: { feeRefundedAt: new Date() } },
		{ session }
	);
	if (claimed.modifiedCount === 0) {
		return NO_REFUND;
	}
	if (!(await getBalances(feePaidBy, session))) {
		return NO_REFUND;
	}
	await credit(feePaidBy, "gems", feeGems, {
		reason: "event.refund",
		ref: ref(_id),
		session,
	});
	return {
		debtPaid: await collectDebt(feePaidBy, feeGems, session),
		gems: feeGems,
	};
}
