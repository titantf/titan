// RSVPs: one registration per user and event (unique index) with counters on
// the event moved in the same transaction.
import {
	EventModel,
	EventRegistrationModel,
	type EventRsvpResponse,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { claimMembership } from "../guilds/claim";
import { type Actor, EventError, type EventLean } from "./access";
import { loadAnyEvent } from "./guild-viewer";
import { effectiveEnd } from "./schedule";
import type { ObjectIdT, Session } from "./types";

const { ObjectId } = mongoose.Types;

/* ---------------------------------- RSVP ---------------------------------- */

async function writeRegistration(
	filter: { eventId: ObjectIdT; userId: ObjectIdT },
	response: EventRsvpResponse | null,
	steamId: string | undefined,
	session: Session
): Promise<EventRsvpResponse | null> {
	if (response === null) {
		const removed = await EventRegistrationModel.findOneAndDelete(filter, {
			session,
		}).lean<{ response: EventRsvpResponse }>();
		return removed?.response ?? null;
	}
	const before = await EventRegistrationModel.findOneAndUpdate(
		filter,
		{ $set: { respondedAt: new Date(), response, steamId } },
		{ returnDocument: "before", session, upsert: true }
	).lean<{ response: EventRsvpResponse }>();
	return before?.response ?? null;
}

/** `$inc` moving one RSVP from `previous` to `next` (empty when unchanged). */
export function counterDelta(
	previous: EventRsvpResponse | null,
	next: EventRsvpResponse | null
): Record<string, number> {
	const inc: Record<string, number> = {};
	if (previous === next) {
		return inc;
	}
	if (previous) {
		inc[`rsvpCounts.${previous}`] = -1;
	}
	if (next) {
		inc[`rsvpCounts.${next}`] = 1;
	}
	return inc;
}

/**
 * Set (or clear with `null`) the viewer's RSVP. One registration per user and
 * event (unique index); counters on the event move in the same transaction.
 * Server-side checks the legacy page skipped: registration must be enabled and
 * the event publicly visible. Only the guild's members answer its own events.
 * After the end nothing changes: who answered before it may rate the event.
 */
/** Popular events see many concurrent RSVPs on one counter document. */
const RSVP_TX = { maxRetries: 30 };

export async function setRsvp(
	actor: Actor,
	eventId: string,
	response: EventRsvpResponse | null
): Promise<{
	counts: EventLean["rsvpCounts"];
	response: EventRsvpResponse | null;
}> {
	const userId = new ObjectId(actor.userId);
	const run = () =>
		withTransaction(async (session) => {
			const event = await loadAnyEvent(eventId, session);
			if (
				!event ||
				(event.guildOnly &&
					!(await claimMembership(actor.userId, session, event.guildId)))
			) {
				throw new EventError("NOT_FOUND", "Event not found");
			}
			if (event.deleted || event.pending) {
				throw new EventError("INVALID_STATE", "This event is not public");
			}
			if (!event.canRegister) {
				throw new EventError(
					"REGISTRATION_CLOSED",
					"Registration is disabled for this event"
				);
			}
			if (effectiveEnd(event) <= new Date()) {
				throw new EventError("REGISTRATION_CLOSED", "This event is over");
			}
			const previous = await writeRegistration(
				{ eventId: event._id, userId },
				response,
				actor.steamId ?? undefined,
				session
			);
			const inc = counterDelta(previous, response);
			const updated =
				Object.keys(inc).length > 0
					? await EventModel.findOneAndUpdate(
							{ _id: event._id },
							{ $inc: inc },
							{ returnDocument: "after", session }
						).lean<EventLean>()
					: event;
			return {
				counts: updated?.rsvpCounts ?? event.rsvpCounts,
				response,
			};
		}, RSVP_TX);
	try {
		return await run();
	} catch (error) {
		// Two concurrent first-time upserts can race on the unique index.
		if ((error as { code?: number }).code === 11_000) {
			return await run();
		}
		throw error;
	}
}

/**
 * Delete every answer of a player whose account goes, and take it off the
 * counters of its event in the same transaction (#6099). One answer at a time:
 * a run that stops half-way goes on with the ones that are left. Returns how
 * many went.
 */
export async function eraseRsvps(userId: ObjectIdT): Promise<number> {
	const ids = await EventRegistrationModel.distinct("_id", { userId });
	for (const _id of ids) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction after another
		await withTransaction(async (session) => {
			const removed = await EventRegistrationModel.findOneAndDelete(
				{ _id },
				{ session }
			).lean<{ eventId: ObjectIdT; response: EventRsvpResponse }>();
			if (removed) {
				await EventModel.updateOne(
					{ _id: removed.eventId },
					{ $inc: counterDelta(removed.response, null) },
					{ session, timestamps: false }
				);
			}
		}, RSVP_TX);
	}
	return ids.length;
}

/** Viewer RSVPs for many events → Map(eventId → response). */
export async function rsvpMap(
	userId: string | null,
	eventIds: ObjectIdT[]
): Promise<Map<string, EventRsvpResponse>> {
	const map = new Map<string, EventRsvpResponse>();
	if (!userId || eventIds.length === 0) {
		return map;
	}
	const rows = await EventRegistrationModel.find(
		{ eventId: { $in: eventIds }, userId },
		{ eventId: 1, response: 1 }
	).lean<{ eventId: ObjectIdT; response: EventRsvpResponse }[]>();
	for (const r of rows) {
		map.set(String(r.eventId), r.response);
	}
	return map;
}
