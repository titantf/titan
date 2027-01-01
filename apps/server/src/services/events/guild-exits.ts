// Guild-only events (#6338) when a player leaves the guild and when it is
// disbanded, and who still gets their reminder.
// Database only: services/guilds/guards imports it.
import {
	EventModel,
	EventRegistrationModel,
	type EventRsvpResponse,
	GuildMemberModel,
	NotificationModel,
	WITH_GUILD_ONLY,
} from "@hype/db";

import type { ObjectIdT, Session } from "./types";

/** The reminder before the start (services/push/alerts). */
export const EVENT_REMINDER_NOTICE = "event.starting_soon";

async function eventsOfGuild(
	guildId: ObjectIdT,
	filter: Record<string, unknown>,
	session: Session
): Promise<ObjectIdT[]> {
	const events = await EventModel.find(
		{ guildId, guildOnly: true, ...filter },
		{ _id: 1 },
		{ session, ...WITH_GUILD_ONLY }
	).lean<{ _id: ObjectIdT }[]>();
	return events.map((event) => event._id);
}

/** Reminders of events their readers can no longer open. */
async function dropReminders(
	eventIds: ObjectIdT[],
	recipientIds: ObjectIdT[],
	session: Session
): Promise<void> {
	await NotificationModel.deleteMany(
		{
			"payload.eventId": { $in: eventIds.map(String) },
			recipientId: { $in: recipientIds },
			type: EVENT_REMINDER_NOTICE,
		},
		{ session }
	);
}

/**
 * A player left the guild or was removed: their answers to its coming events
 * go, and so do the reminders they have. What they host stays the guild's.
 */
export async function leaveGuildEvents(
	guildId: ObjectIdT,
	userId: ObjectIdT,
	session: Session
): Promise<void> {
	const eventIds = await eventsOfGuild(guildId, {}, session);
	if (eventIds.length === 0) {
		return;
	}
	const coming = await eventsOfGuild(
		guildId,
		{ startAt: { $gt: new Date() } },
		session
	);
	const answers = await EventRegistrationModel.find(
		{ eventId: { $in: coming }, userId },
		{ eventId: 1, response: 1 },
		{ session }
	).lean<
		{ _id: ObjectIdT; eventId: ObjectIdT; response: EventRsvpResponse }[]
	>();
	if (answers.length > 0) {
		await EventRegistrationModel.deleteMany(
			{ _id: { $in: answers.map((answer) => answer._id) } },
			{ session }
		);
		await EventModel.bulkWrite(
			answers.map(({ eventId, response }) => ({
				updateOne: {
					filter: { _id: eventId },
					update: { $inc: { [`rsvpCounts.${response}`]: -1 } },
				},
			})),
			{ session }
		);
	}
	await dropReminders(eventIds, [userId], session);
}

/** The guild is disbanded: its events that are not over are cancelled. */
export async function cancelGuildEvents(
	guildId: ObjectIdT,
	memberIds: ObjectIdT[],
	session: Session
): Promise<void> {
	const now = new Date();
	const eventIds = await eventsOfGuild(guildId, {}, session);
	if (eventIds.length === 0) {
		return;
	}
	await EventModel.updateMany(
		{
			$or: [{ startAt: { $gt: now } }, { endAt: { $gt: now } }],
			_id: { $in: eventIds },
			deleted: false,
		},
		{
			$set: {
				deleted: true,
				remarks: "The guild was disbanded.",
				removedAt: now,
			},
		},
		{ session }
	);
	await dropReminders(eventIds, memberIds, session);
}

/**
 * Of these answers, the ones of players the guild has right now. It writes
 * their member rows: of a reminder and a player who leaves at the same moment
 * one runs again, so nobody is reminded of an event they lost.
 */
export async function stillInGuild<T extends { userId: ObjectIdT }>(
	answers: T[],
	guildId: ObjectIdT | null | undefined,
	session: Session
): Promise<T[]> {
	if (!guildId || answers.length === 0) {
		return [];
	}
	const filter = {
		guildId,
		userId: { $in: answers.map((answer) => answer.userId) },
	};
	await GuildMemberModel.updateMany(
		filter,
		{ $set: { updatedAt: new Date() } },
		{ session }
	);
	const members = await GuildMemberModel.find(
		filter,
		{ userId: 1 },
		{ session }
	).lean<{ userId: ObjectIdT }[]>();
	const ids = new Set(members.map((member) => String(member.userId)));
	return answers.filter((answer) => ids.has(String(answer.userId)));
}
