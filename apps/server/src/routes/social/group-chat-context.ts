// What the two files of guild and group chat routes share (#1964).
import {
	GROUP_CHAT_ADDS_PER_HOUR,
	type GroupPlayersAdded,
	groupChatRefSchema,
	NEW_GROUP_CHATS_PER_HOUR,
} from "@hype/contracts/group-chats";
import { mongoose } from "@hype/db";
import { z } from "zod";

import { type AppContext, currentUser, tooManyRequests } from "../../lib/http";
import { giveBackMongo, hitMongo } from "../../lib/rate-limit";

export const chatParam = z.object({ chat: groupChatRefSchema });

export const viewerId = (c: AppContext) =>
	new mongoose.Types.ObjectId(currentUser(c).id);

/** The answer of a write that has nothing else to say. */
export const DONE = { ok: true } as const;

export const CHAT_NOT_FOUND = { code: "CHAT_NOT_FOUND", status: 404 } as const;
export const GUILD_CHAT = { code: "GUILD_CHAT", status: 400 } as const;
export const NOT_ALLOWED = { code: "NOT_ALLOWED", status: 403 } as const;
export const SILENCED = { code: "SILENCED", status: 403 } as const;

const HOUR_MS = 60 * 60 * 1000;

type ObjectId = mongoose.Types.ObjectId;

interface HourlyLimit {
	key: string;
	max: number;
	/** What a player past the limit reads. */
	message: string;
	/** How much of `max` the whole request asks for. */
	times: number;
}

/**
 * Does `work` within an hourly limit (#6692). All of `times` is counted in one
 * step before it, so two requests at once cannot pass the limit together. What
 * was not used is given back: all of it after a refusal or a failure, else what
 * `used` leaves of it.
 */
async function withinHour<T>(
	{ key, max, message, times }: HourlyLimit,
	work: () => Promise<T>,
	used: (done: T) => number = () => times
): Promise<T> {
	const { count, resetAt } = await hitMongo(key, HOUR_MS, times);
	if (count > max) {
		await giveBackMongo(key, resetAt, times);
		throw tooManyRequests(message, resetAt);
	}
	let done: T;
	try {
		done = await work();
	} catch (error) {
		await giveBackMongo(key, resetAt, times);
		throw error;
	}
	const unused = times - used(done);
	if (unused > 0) {
		await giveBackMongo(key, resetAt, unused);
	}
	return done;
}

/** One new group of the hour; a group that was not made does not count. */
export const withinNewGroups = <T>(
	me: ObjectId,
	work: () => Promise<T>
): Promise<T> =>
	withinHour(
		{
			key: `social.group.new:u:${me}`,
			max: NEW_GROUP_CHATS_PER_HOUR,
			message: "You started many groups. Try again in an hour.",
			times: 1,
		},
		work
	);

/** The players of the hour; only who got in or was asked counts. */
export const withinAdds = (
	me: ObjectId,
	players: readonly string[],
	work: () => Promise<GroupPlayersAdded>
): Promise<GroupPlayersAdded> =>
	withinHour(
		{
			key: `social.group.add:u:${me}`,
			max: GROUP_CHAT_ADDS_PER_HOUR,
			message: "You added many players. Try again in an hour.",
			times: players.length,
		},
		work,
		({ added, invited }) => added.length + invited.length
	);
