// The browsers that turned notifications on (#1532).
import { DomainError } from "@hype/contracts/errors";
import {
	MAX_WEB_PUSH_PER_USER,
	type RegisterWebPushRequest,
} from "@hype/contracts/push";
import { mongoose, WebPushSubscriptionModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { isLiveSession } from "./tokens";

type ObjectId = mongoose.Types.ObjectId;

export interface WebPushOwner {
	/** Hash of the network the browser is on (lib/network-key.ts). */
	network: string;
	sessionId: string;
	userId: string;
}

/**
 * A browser holds one subscription for the site. It follows the account that
 * is signed in there: it moves once the previous account's session in that
 * browser has ended, so nobody who learned an endpoint can take it over.
 */
async function guardAccountMove(
	endpoint: string,
	userId: string,
	now: Date
): Promise<void> {
	const existing = await WebPushSubscriptionModel.findOne({ endpoint })
		.select({ sessionId: 1, userId: 1 })
		.lean<{ sessionId: ObjectId; userId: ObjectId }>();
	if (
		existing &&
		String(existing.userId) !== userId &&
		(await isLiveSession(existing.sessionId, existing.userId, now))
	) {
		throw new DomainError(
			409,
			"PUSH_TOKEN_IN_USE",
			"This browser is still signed in to another account"
		);
	}
}

/**
 * Save this browser for the calling session (upsert). The site repeats the
 * call on later visits: it refreshes the session, the network and
 * `lastUsedAt`. The least recently used browsers above the cap are dropped.
 */
export async function registerWebPush(
	{ network, sessionId, userId }: WebPushOwner,
	input: RegisterWebPushRequest,
	now = new Date()
): Promise<void> {
	const owner = new mongoose.Types.ObjectId(userId);
	await guardAccountMove(input.endpoint, userId, now);
	const { endpoint } = input;
	// Another account's shown notifications must not move with the browser.
	await WebPushSubscriptionModel.updateOne(
		{ endpoint, userId: { $ne: owner } },
		{ $set: { shown: [] } }
	);
	const save = () =>
		WebPushSubscriptionModel.updateOne(
			{ endpoint },
			{
				$set: {
					auth: input.keys.auth,
					lastUsedAt: now,
					network,
					p256dh: input.keys.p256dh,
					phone: input.phone,
					sessionId: new mongoose.Types.ObjectId(sessionId),
					userId: owner,
				},
				$setOnInsert: { createdAt: now },
			},
			{ upsert: true }
		);
	try {
		await save();
	} catch (error) {
		// Two tabs registering the same new subscription: the loser updates.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		await save();
	}
	const surplus = await WebPushSubscriptionModel.find({ userId: owner })
		.sort({ lastUsedAt: -1, _id: -1 })
		.skip(MAX_WEB_PUSH_PER_USER)
		.select({ _id: 1 })
		.lean();
	if (surplus.length > 0) {
		await WebPushSubscriptionModel.deleteMany({
			_id: { $in: surplus.map((s) => s._id) },
		});
	}
}

/** Forget one of the caller's browsers. */
export async function removeWebPush(
	userId: string,
	endpoint: string
): Promise<boolean> {
	const result = await WebPushSubscriptionModel.deleteOne({ endpoint, userId });
	return result.deletedCount > 0;
}
