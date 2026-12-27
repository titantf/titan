// Event moderation: a host deletes their own event; staff reject, remove,
// restore and approve. Every staff decision on someone else's event stores
// the reviewer on the event and leaves a specific row in the staff log, in
// the same transaction as the change.
import { EventModel, mongoose, NotificationModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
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
import { refundEventFee } from "./fee";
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

/** The gems given back: only for a whole event that still waited for review. */
async function refundRejected(
	root: LoadedEvent,
	whole: boolean,
	session: Session
): Promise<number> {
	return whole && root.pending && !root.deleted
		? await refundEventFee(root, session)
		: 0;
}

/** The host's notice and the staff log row of a removal by staff. */
async function reportStaffRemoval(
	actor: Actor,
	event: LoadedEvent,
	why: string,
	{ modifiedCount, refunded }: { modifiedCount: number; refunded: number },
	session: Session
) {
	const gems = `${refunded} ${refunded === 1 ? "gem" : "gems"}`;
	await notify(
		event.hostId,
		"event.rejected",
		"Event Rejected",
		`Event "${event.title}" has been reviewed and rejected by a moderator. (Reason: ${why})${refunded > 0 ? ` You got your ${gems} back.` : ""}`,
		event._id,
		session
	);
	const before = visibility(event);
	await logStaffAction(
		staffActor(actor),
		`${before === "pending" ? "rejected" : "removed"} ${label(event)} (${before} -> removed${dates(modifiedCount)}${refunded > 0 ? `; ${gems} refunded` : ""}) reason: ${why}`,
		{ session }
	);
}

export async function deleteEvent(
	actor: Actor,
	id: string,
	{ reason, all }: { reason: string; all: boolean }
) {
	return await withTransaction(async (session) => {
		const event = await mustLoad(id, session);
		const root = event.parentId
			? await mustLoad(String(event.parentId), session)
			: event;
		const owner = isHost(actor, root);
		if (!(owner || isStaff(actor))) {
			throw new EventError("FORBIDDEN", "You cannot delete this event");
		}
		if (!owner) {
			await assertStaffOutranksHost(actor, root, session);
		}
		const why = reason.trim();
		if (!owner && why.length < STAFF_REASON_MIN) {
			throw new EventError(
				"REASON_REQUIRED",
				`Give a reason of at least ${STAFF_REASON_MIN} characters. The host is told why.`
			);
		}
		const filter = all
			? { $or: [{ _id: root._id }, { parentId: root._id }] }
			: { _id: event._id };
		const res = await EventModel.updateMany(
			filter,
			{
				$set: {
					deleted: true,
					remarks: why,
					...(owner ? {} : reviewed(actor)),
				},
			},
			{ session }
		);
		await syncEventPack(root._id, { session });
		if (!owner) {
			const whole = all || !event.parentId;
			await reportStaffRemoval(
				actor,
				event,
				why,
				{
					modifiedCount: res.modifiedCount,
					refunded: await refundRejected(root, whole, session),
				},
				session
			);
		}
		return { updated: res.modifiedCount };
	});
}

/** Staff: undelete (and un-pend) an event, or its whole series with `all`. */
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
		const filter = all
			? { $or: [{ _id: rootId }, { parentId: rootId }] }
			: { _id: event._id };
		const res = await EventModel.updateMany(
			filter,
			{
				$set: {
					deleted: false,
					pending: false,
					remarks: "",
					...reviewed(actor),
				},
			},
			{ session }
		);
		await syncEventPack(rootId, { session });
		await logStaffAction(
			staffActor(actor),
			`restored ${label(event)} (${visibility(event)} -> public${dates(res.modifiedCount)})`,
			{ session }
		);
		return { updated: res.modifiedCount };
	});
}

/** Staff: approve a pending event and its series, notifying the host. */
export async function approveEvent(actor: Actor, id: string) {
	if (!isStaff(actor)) {
		throw new EventError("FORBIDDEN");
	}
	return await withTransaction(async (session) => {
		const event = await mustLoad(id, session);
		const rootId = event.parentId ?? event._id;
		const res = await EventModel.updateMany(
			{ $or: [{ _id: rootId }, { parentId: rootId }] },
			{ $set: { deleted: false, pending: false, ...reviewed(actor) } },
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
			`approved ${label(event)} (${visibility(event)} -> public${dates(res.modifiedCount)})`,
			{ session }
		);
		return { updated: res.modifiedCount };
	});
}
