// Event moderation: a host deletes their own event; staff reject, remove,
// restore and approve. Every staff decision on someone else's event stores
// the reviewer on the event and leaves a specific row in the staff log, in
// the same transaction as the change.
import { EventModel, mongoose, NotificationModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { versionOf } from "../../lib/edit-version";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { debtPaidText } from "../tradebot/collect-debt";
import {
	type Actor,
	canRemoveAsStaff,
	EventError,
	type EventLean,
	hostRoles,
	isHost,
	isStaff,
	mustLoad,
} from "./access";
import { syncEventPack } from "./campaign-dates";
import { type FeeRefund, NO_REFUND, refundEventFee } from "./fee";
import {
	dateInReview,
	datesOf,
	lastRemoved,
	wasApproved,
} from "./series-review";
import type { ObjectIdT, Session } from "./types";

const { ObjectId } = mongoose.Types;

/** Shortest reason staff must give to remove someone else's event. */
export const STAFF_REASON_MIN = 3;

/** The staff member as the staff log stores them. */
export const staffActor = (actor: Actor): StaffActor => ({
	id: actor.userId,
	name: actor.name || "Staff",
	steamId: actor.steamId ?? null,
});

/** "pending" / "removed" / "public": the visibility of an event in the log. */
function visibility(event: Pick<EventLean, "deleted" | "pending">) {
	if (event.deleted) {
		return "removed";
	}
	return event.pending ? "pending" : "public";
}

/** `"Title" (id)`, plus how many dates changed when it was more than one. */
export const label = (event: Pick<EventLean, "_id" | "title">) =>
	`event "${event.title}" (${String(event._id)})`;
const dates = (n: number) => (n > 1 ? `; ${n} dates` : "");

const reviewed = (actor: Actor) => ({
	reviewedAt: new Date(),
	reviewedBy: new ObjectId(actor.userId),
});

async function notify(
	recipientId: ObjectIdT | null | undefined,
	type: "event.approved" | "event.rejected",
	title: string,
	message: string,
	eventId: ObjectIdT,
	session: Session
) {
	if (!recipientId) {
		return;
	}
	await NotificationModel.create(
		[
			{
				category: "support", // legacy sender_name "Titan.TF Support"
				message,
				payload: { eventId: String(eventId), href: `/events/${eventId}` },
				recipientId,
				title,
				type,
			},
		],
		{ session }
	);
}

/**
 * Soft-delete (owner) or reject (staff) an event; `all` also deletes every
 * occurrence of its series. Staff deleting someone else's event must say why
 * (the host is notified with the reason, legacy "Event Rejected") and the
 * staff log gets a row. A host deleting their own event needs no reason.
 * A rejected event (it waited for review) gives its fee back, see ./fee.
 */
type LoadedEvent = Awaited<ReturnType<typeof mustLoad>>;

/** Staff may remove an event only when they outrank its host (moved unchanged from deleteEvent). */
async function assertStaffOutranksHost(
	actor: Actor,
	root: LoadedEvent,
	session: Session
) {
	const roles = await hostRoles([root.hostId], session);
	const host = root.hostId ? { role: roles.get(String(root.hostId)) } : null;
	if (!canRemoveAsStaff(actor, host)) {
		throw new EventError("FORBIDDEN", "The host has an equal or higher role");
	}
}

/** Refuses a decision on an event that no longer waits for review. */
function assertWaiting(event: LoadedEvent): void {
	if (event.deleted) {
		throw new EventError(
			"INVALID_STATE",
			"This event was already rejected or deleted. It no longer waits for review."
		);
	}
	if (!event.pending) {
		throw new EventError(
			"INVALID_STATE",
			"This event was already approved. It no longer waits for review."
		);
	}
}

/**
 * The gems given back for rejected dates: only when no date of the event is
 * left, and never once it was approved. An edit sends a public event back to
 * review, and rejecting that edit does not make the event free. `approved` and
 * `waited` say how the event stood before this rejection.
 */
async function refundRejected(
	root: LoadedEvent,
	{ approved, waited }: { approved: boolean; waited: boolean },
	session: Session
): Promise<FeeRefund> {
	if (approved || !waited) {
		return NO_REFUND;
	}
	const left = await EventModel.exists({
		...datesOf(root._id),
		deleted: false,
	}).session(session);
	return left ? NO_REFUND : await refundEventFee(root, session);
}

/** The host's notice and the staff log row of a removal by staff. */
export async function reportStaffRemoval(
	actor: Actor,
	event: LoadedEvent,
	why: string,
	{
		modifiedCount,
		refunded,
		waited,
	}: { modifiedCount: number; refunded: FeeRefund; waited: boolean },
	session: Session
) {
	const gems = `${refunded.gems} ${refunded.gems === 1 ? "gem" : "gems"}`;
	await notify(
		event.hostId,
		"event.rejected",
		"Event Rejected",
		`Event "${event.title}" has been reviewed and rejected by a moderator. (Reason: ${why})${refunded.gems > 0 ? ` You got your ${gems} back.${debtPaidText(refunded.debtPaid)}` : ""}`,
		event._id,
		session
	);
	await logStaffAction(
		staffActor(actor),
		`${waited ? "rejected" : "removed"} ${label(event)} (${waited ? "pending" : "public"} -> removed${dates(modifiedCount)}${refunded.gems > 0 ? `; ${gems} refunded` : ""}) reason: ${why}`,
		{ session }
	);
}

/** What must hold before staff remove an event of somebody else. */
export async function assertStaffMayRemove(
	actor: Actor,
	{ event, root }: { event: LoadedEvent; root: LoadedEvent },
	{ all, waiting, why }: { all: boolean; waiting: boolean; why: string },
	session: Session
): Promise<void> {
	if (!isStaff(actor)) {
		throw new EventError("FORBIDDEN", "You cannot delete this event");
	}
	await assertStaffOutranksHost(actor, root, session);
	if (why.length < STAFF_REASON_MIN) {
		throw new EventError(
			"REASON_REQUIRED",
			`Give a reason of at least ${STAFF_REASON_MIN} characters. The host is told why.`
		);
	}
	if (waiting) {
		// The first date stands for its series, also when it was cancelled.
		const series = all || !event.parentId;
		assertWaiting(series ? await dateInReview(event, session) : event);
	}
}

export interface Removal {
	all: boolean;
	reason: string;
	/** Staff reject an event that waited for review on their page. */
	waiting?: boolean;
}

export async function deleteEvent(
	actor: Actor,
	id: string,
	{ all, reason, waiting = false }: Removal
) {
	return await withTransaction(async (session) => {
		const event = await mustLoad(id, session);
		const root = event.parentId
			? await mustLoad(String(event.parentId), session)
			: event;
		const owner = isHost(actor, root);
		const why = reason.trim();
		if (!owner) {
			await assertStaffMayRemove(
				actor,
				{ event, root },
				{ all, waiting, why },
				session
			);
		}
		const filter = {
			...(all ? datesOf(root._id) : { _id: event._id }),
			// What is gone already keeps its reason, its time and who removed it.
			deleted: false,
		};
		const waited = await EventModel.exists({
			...filter,
			pending: true,
		}).session(session);
		const approved = await wasApproved(root._id, session);
		const res = await EventModel.updateMany(
			filter,
			{
				$set: {
					deleted: true,
					remarks: why,
					removedAt: new Date(),
					...(owner ? {} : reviewed(actor)),
				},
			},
			{ session }
		);
		if (!owner && res.matchedCount === 0) {
			throw new EventError("INVALID_STATE", "This event was already removed.");
		}
		await syncEventPack(root._id, { session });
		if (!owner) {
			await reportStaffRemoval(
				actor,
				event,
				why,
				{
					modifiedCount: res.modifiedCount,
					refunded: await refundRejected(
						root,
						{ approved, waited: waited !== null },
						session
					),
					waited: waited !== null,
				},
				session
			);
		}
		return { updated: res.modifiedCount };
	});
}

/**
 * Staff: undelete (and un-pend) an event. `all` undoes the last removal of its
 * series: dates that were cancelled before it stay cancelled.
 */
export async function restoreEvent(
	actor: Actor,
	id: string,
	{ all }: { all: boolean }
) {
	if (!isStaff(actor)) {
		throw new EventError("FORBIDDEN");
	}
	return await withTransaction(async (session) => {
		const event = await mustLoad(id, session);
		const rootId = event.parentId ?? event._id;
		const res = await EventModel.updateMany(
			all ? await lastRemoved(rootId, session) : { _id: event._id },
			{
				$set: {
					deleted: false,
					pending: false,
					remarks: "",
					...reviewed(actor),
				},
				$unset: { removedAt: 1 },
			},
			{ session }
		);
		if (all) {
			if (res.matchedCount === 0) {
				throw new EventError(
					"INVALID_STATE",
					"No date of this event is removed."
				);
			}
			// New dates copy the first one, which may still be cancelled.
			await EventModel.updateMany(
				datesOf(rootId),
				{ $set: { pending: false } },
				{ session }
			);
		}
		await syncEventPack(rootId, { session });
		await logStaffAction(
			staffActor(actor),
			`restored ${label(event)} (${visibility(event)} -> public${dates(res.modifiedCount)})`,
			{ session }
		);
		return { updated: res.modifiedCount };
	});
}

/**
 * Staff: approve a pending event and its series, notifying the host. Dates
 * that were cancelled stay cancelled: `restoreEvent` brings one back. With a
 * `version`, only while the host changed nothing since staff read it.
 */
export async function approveEvent(
	actor: Actor,
	id: string,
	{ version }: { version?: string } = {}
) {
	if (!isStaff(actor)) {
		throw new EventError("FORBIDDEN");
	}
	return await withTransaction(async (session) => {
		const event = await mustLoad(id, session);
		assertWaiting(await dateInReview(event, session));
		if (version !== undefined && version !== versionOf(event)) {
			throw new EventError(
				"INVALID_STATE",
				"The host changed this event after you opened it. Read it again before you approve it."
			);
		}
		const rootId = event.parentId ?? event._id;
		const res = await EventModel.updateMany(
			{ ...datesOf(rootId), deleted: false, pending: true },
			{ $set: { pending: false, ...reviewed(actor) } },
			{ session }
		);
		// New dates copy the first one, which may be a cancelled one.
		await EventModel.updateMany(
			{ ...datesOf(rootId), deleted: true },
			{ $set: { pending: false } },
			{ session }
		);
		await syncEventPack(rootId, { session });
		await notify(
			event.hostId,
			"event.approved",
			"Event Approved",
			`Event "${event.title}" has been reviewed and approved by a moderator. Thank you for contributing to the community and we wish your event a big success!`,
			event._id,
			session
		);
		await logStaffAction(
			staffActor(actor),
			`approved ${label(event)} (pending -> public${dates(res.modifiedCount)})`,
			{ session }
		);
		return { updated: res.modifiedCount };
	});
}
