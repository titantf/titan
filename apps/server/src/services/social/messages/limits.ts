// How much one player may write in private (#249), on the website and in game
// (#1967) together: both count on the same two counters.
import {
	NEW_CONVERSATIONS_PER_HOUR,
	PRIVATE_MESSAGES_PER_MINUTE,
} from "@hype/contracts/private-messages";
import type { mongoose } from "@hype/db";

import { tooManyRequests } from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import { hasConversation } from "./send";

type ObjectId = mongoose.Types.ObjectId;

/** `rateLimit` key of the website's send route; `countMessage` hits the same. */
export const SEND_LIMIT_KEY = "social.message.send";
export const SEND_WINDOW_MS = 60_000;
const HOUR_MS = 60 * 60 * 1000;

/** One message of a player outside the website's own rate limiter. */
export async function countMessage(userId: ObjectId): Promise<void> {
	const { count, resetAt } = await hitMongo(
		`${SEND_LIMIT_KEY}:u:${userId}`,
		SEND_WINDOW_MS
	);
	if (count > PRIVATE_MESSAGES_PER_MINUTE) {
		throw tooManyRequests(
			"You send messages too fast. Wait a minute.",
			resetAt
		);
	}
}

/** Writing to many strangers in a row is spam; an answer never counts. */
export async function limitNewConversations(
	userId: ObjectId,
	partnerId: ObjectId
): Promise<void> {
	if (await hasConversation(userId, partnerId)) {
		return;
	}
	const { count, resetAt } = await hitMongo(
		`social.message.new:u:${userId}`,
		HOUR_MS
	);
	if (count > NEW_CONVERSATIONS_PER_HOUR) {
		throw tooManyRequests(
			"You wrote to many new players. Try again in an hour.",
			resetAt
		);
	}
}
