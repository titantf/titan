// mongoose types/helpers via @hype/db (apps/server does not depend on mongoose directly).
import { mongoose, RateLimitModel } from "@hype/db";

export type ObjectIdType = mongoose.Types.ObjectId;
export type ClientSession = mongoose.ClientSession;
export const { ObjectId } = mongoose.Types;
export const isValidObjectId = (value: unknown): boolean =>
	mongoose.isValidObjectId(value);

/** Lock rows expire on their own (TTL index on `rate_limits.resetAt`). */
const LOCK_TTL_MS = 60_000;
/**
 * Sends about one thing wait on one lock row, so a few quick sends must not
 * use up the tries and answer 503 while the first one was saved.
 */
export const LOCK_TX = { maxRetries: 20 };

/**
 * Two sends about `what` at once: both write this row, so one of them runs
 * again and then sees what the other saved. Call it first in the transaction,
 * then check for an earlier one with the same session.
 */
export async function lockSends(
	what: string,
	session: ClientSession
): Promise<void> {
	await RateLimitModel.updateOne(
		{ key: `lock:support.${what}` },
		{
			$inc: { count: 1 },
			$set: { resetAt: new Date(Date.now() + LOCK_TTL_MS) },
		},
		{ session, upsert: true }
	);
}
