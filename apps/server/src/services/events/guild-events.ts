// Guild-only events (#6338): officers and the Guildmaster plan, change and
// cancel an event for their guild alone. It is one row of `events` with one
// date, shown at once: no review, no fee, no co-hosts, contracts, bonuses or
// staff tags, so it changes nothing outside the guild. Who sees it:
// ./guild-viewer. Leaving and disbanding: ./guild-exits.
import { GUILD_EVENTS_MAX } from "@hype/contracts/events";
import { guildCan } from "@hype/contracts/guilds-limits";
import { EventModel, GuildModel, mongoose, WITH_GUILD_ONLY } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { claimMembership } from "../guilds/claim";
import { type Actor, EventError, type EventLean, isStaff } from "./access";
import { NO_REFUND } from "./fee";
import { guildEventAccess, loadAnyEvent, seatOf } from "./guild-viewer";
import {
	assertStaffMayRemove,
	type Removal,
	reportStaffRemoval,
} from "./moderation";
import { normalizeTags, raidTagPolicy } from "./raid-tag";
import { effectiveEnd, notEnded } from "./schedule";
import type { ObjectIdT, Session } from "./types";
import type { EventInput } from "./validation";

const { ObjectId } = mongoose.Types;

const onlyOfficers = () =>
	new EventError(
		"FORBIDDEN",
		"Only the officers and the Guildmaster can plan events for the guild"
	);

/** The fields a guild's event takes from the form. The rest stays unset. */
const fieldsOf = (input: EventInput) => ({
	banner: input.banner,
	canRegister: input.canRegister,
	description: input.description,
	endAt: input.endAt,
	link: input.link,
	serverIp: input.serverIp,
	startAt: input.startAt,
	tags: normalizeTags(raidTagPolicy(input.tags, false)),
	title: input.title,
	...(input.timeZone ? { timeZone: input.timeZone } : {}),
});

/** Is this an event for one guild? False also when there is none. */
export async function isGuildEvent(id: string): Promise<boolean> {
	return Boolean((await loadAnyEvent(id))?.guildOnly);
}

/**
 * Refuses one more coming event for a guild that has the most it can have. It
 * writes the guild's row: of two officers at once one runs again, and then
 * counts what the other planned.
 */
async function assertRoom(guildId: ObjectIdT, session: Session): Promise<void> {
	const now = new Date();
	await GuildModel.updateOne(
		{ _id: guildId },
		{ $set: { updatedAt: now } },
		{ session }
	);
	const coming = await EventModel.countDocuments({
		$or: notEnded(now),
		deleted: false,
		guildId,
		guildOnly: true,
	})
		.setOptions(WITH_GUILD_ONLY)
		.session(session);
	if (coming >= GUILD_EVENTS_MAX) {
		throw new EventError(
			"INVALID_STATE",
			`Your guild has ${GUILD_EVENTS_MAX} coming events, the most it can have. Cancel one or wait until one is over.`
		);
	}
}

export async function createGuildEvent(
	actor: Actor,
	input: EventInput
): Promise<EventLean> {
	return await withTransaction(async (session) => {
		const seat = await claimMembership(actor.userId, session);
		if (!(seat && guildCan(seat.rank, "events"))) {
			throw onlyOfficers();
		}
		await assertRoom(seat.guildId, session);
		const [event] = await EventModel.create(
			[
				{
					...fieldsOf(input),
					guildId: seat.guildId,
					guildOnly: true,
					hostId: new ObjectId(actor.userId),
					hostSteamId: actor.steamId ?? null,
					pending: false,
				},
			],
			{ session }
		);
		if (!event) {
			throw new Error("Event insert failed");
		}
		return event.toObject() as unknown as EventLean;
	});
}

/** The event and what the actor may do; refuses whoever may not know of it. */
async function claimEvent(actor: Actor, id: string, session: Session) {
	const event = await loadAnyEvent(id, session);
	const seat = event?.guildId
		? await claimMembership(actor.userId, session, event.guildId)
		: null;
	if (!(event && (seat || isStaff(actor)))) {
		throw new EventError("NOT_FOUND", "Event not found");
	}
	return { event, manages: guildCan(seat?.rank, "events") };
}

export async function updateGuildEvent(
	actor: Actor,
	id: string,
	input: EventInput
): Promise<EventLean> {
	return await withTransaction(async (session) => {
		const { event, manages } = await claimEvent(actor, id, session);
		if (!manages) {
			throw onlyOfficers();
		}
		// An old event with a new date is a coming one again.
		const now = new Date();
		const wasComing = effectiveEnd(event) > now;
		const comes = effectiveEnd(input) > now;
		if (event.guildId && !(event.deleted || wasComing) && comes) {
			await assertRoom(event.guildId, session);
		}
		const updated = await EventModel.findOneAndUpdate(
			{ _id: event._id, deleted: false },
			{ $set: fieldsOf(input) },
			{ returnDocument: "after", session }
		).lean<EventLean>();
		if (!updated) {
			throw new EventError("INVALID_STATE", "This event was cancelled");
		}
		return updated;
	});
}

/** Officers cancel it without a reason; site staff say why, as for any event. */
export async function removeGuildEvent(
	actor: Actor,
	id: string,
	{ reason, waiting = false }: Removal
): Promise<{ updated: number }> {
	return await withTransaction(async (session) => {
		const { event, manages } = await claimEvent(actor, id, session);
		const why = reason.trim();
		if (!manages) {
			if (!isStaff(actor)) {
				throw onlyOfficers();
			}
			await assertStaffMayRemove(
				actor,
				{ event, root: event },
				{ all: false, waiting, why },
				session
			);
		}
		const { modifiedCount } = await EventModel.updateOne(
			{ _id: event._id, deleted: false },
			{
				$set: {
					deleted: true,
					remarks: why,
					removedAt: new Date(),
					...(manages
						? {}
						: {
								reviewedAt: new Date(),
								reviewedBy: new ObjectId(actor.userId),
							}),
				},
			},
			{ session }
		);
		if (modifiedCount === 0) {
			throw new EventError("INVALID_STATE", "This event was already removed.");
		}
		if (!manages) {
			await reportStaffRemoval(
				actor,
				event,
				why,
				{ modifiedCount, refunded: NO_REFUND, waited: false },
				session
			);
		}
		return { updated: modifiedCount };
	});
}

/** The event for its edit form, for whoever may change it. */
export async function guildEventToEdit(
	actor: Actor,
	event: EventLean
): Promise<EventLean> {
	const access = guildEventAccess(event, actor, await seatOf(actor));
	if (!access.opens) {
		throw new EventError("NOT_FOUND", "Event not found");
	}
	if (!access.manages) {
		throw onlyOfficers();
	}
	return event;
}
