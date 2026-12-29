// Device (Expo push token) registry.

import { DomainError } from "@hype/contracts/errors";
import {
	MAX_PUSH_TOKENS_PER_USER,
	type PushPlatform,
	type PushTokenDto,
	type RegisterPushTokenRequest,
	type RegisterPushTokenResponse,
} from "@hype/contracts/push";
import { mongoose, PushTokenModel, SessionModel } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { isObjectIdString } from "@hype/db/lib/text";
import { logEvent } from "../../lib/request-log";

interface TokenRow {
	_id: mongoose.Types.ObjectId;
	createdAt: Date;
	deviceName?: string | null;
	lastUsedAt: Date;
	platform: string;
}

export const toPushTokenDto = (row: TokenRow): PushTokenDto => ({
	createdAt: createdIsoOf(row),
	deviceName: row.deviceName ?? "",
	id: String(row._id),
	lastUsedAt: row.lastUsedAt.toISOString(),
	platform: row.platform as PushPlatform,
});

/** Who registers a token: the user and the session making the request. */
export interface PushTokenOwner {
	sessionId: string | null;
	userId: string;
}

/** True while `sessionId` is a live (unexpired) session of `userId`. */
export async function isLiveSession(
	sessionId: mongoose.Types.ObjectId | string | null | undefined,
	userId: mongoose.Types.ObjectId | string,
	now = new Date()
): Promise<boolean> {
	if (!sessionId) {
		return false;
	}
	const found = await SessionModel.exists({
		_id: sessionId,
		expiresAt: { $gt: now },
		userId,
	});
	return found !== null;
}

/**
 * A token may move to another account only once the previous owner's session
 * on that device has ended (signed out, revoked or expired). While it is
 * live, someone who merely learned the token cannot take the device's pushes
 * away from its signed-in user. Every move between accounts is audited.
 */
async function guardAccountMove(
	token: string,
	userId: string,
	now: Date
): Promise<void> {
	const existing = await PushTokenModel.findOne({ token })
		.select({ removedAt: 1, sessionId: 1, userId: 1 })
		.lean<{
			_id: mongoose.Types.ObjectId;
			removedAt?: Date | null;
			sessionId?: mongoose.Types.ObjectId | null;
			userId: mongoose.Types.ObjectId;
		}>();
	if (!existing || String(existing.userId) === userId) {
		return;
	}
	// A removed phone gets no pushes: there are none to take away.
	const blocked =
		!existing.removedAt &&
		(await isLiveSession(existing.sessionId, existing.userId, now));
	logEvent("info", {
		action: blocked ? "push.token_move_blocked" : "push.token_moved",
		push: {
			action: blocked ? "token-move-blocked" : "token-moved",
			deviceId: String(existing._id),
			fromUserId: String(existing.userId),
			toUserId: userId,
		},
	});
	if (blocked) {
		throw new DomainError(
			409,
			"PUSH_TOKEN_IN_USE",
			"This device is still signed in to another account"
		);
	}
}

/**
 * The phones the player removed while this session stays signed in on them. By
 * session, not by token: the token of a phone can change.
 */
const removedPhones = ({ sessionId, userId }: PushTokenOwner) => ({
	removedAt: { $ne: null },
	sessionId,
	userId,
});

/**
 * Upsert a device for the calling session. A token registered by another
 * account moves to this one only when that account's session on the device
 * has ended (else 409 PUSH_TOKEN_IN_USE). Keeps at most
 * MAX_PUSH_TOKENS_PER_USER devices, dropping the least recently used.
 * Repeating the same call is a no-op apart from `lastUsedAt` / `sessionId`.
 * A phone removed from another device stays removed while the app registers by
 * itself (`turnOn: false`), until the player turns push on there or signs in
 * again.
 */
export async function registerPushToken(
	caller: PushTokenOwner,
	input: RegisterPushTokenRequest,
	now = new Date()
): Promise<RegisterPushTokenResponse> {
	const { sessionId, userId } = caller;
	const owner = new mongoose.Types.ObjectId(userId);
	if (sessionId && input.turnOn === false) {
		const gone = await PushTokenModel.findOne(
			removedPhones(caller)
		).lean<TokenRow>();
		if (gone) {
			return { device: toPushTokenDto(gone), evicted: 0, removed: true };
		}
	}
	await guardAccountMove(input.token, userId, now);
	const update = {
		$set: {
			lastUsedAt: now,
			platform: input.platform,
			sessionId: sessionId ? new mongoose.Types.ObjectId(sessionId) : null,
			userId: owner,
			...(input.deviceName === undefined
				? {}
				: { deviceName: input.deviceName }),
		},
		$setOnInsert: { createdAt: now },
		$unset: { removedAt: 1 },
	};
	let row: TokenRow | null;
	try {
		row = await PushTokenModel.findOneAndUpdate(
			{ token: input.token },
			update,
			{
				returnDocument: "after",
				upsert: true,
			}
		).lean<TokenRow>();
	} catch (error) {
		// Two concurrent first registrations of the same token: the loser updates.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		row = await PushTokenModel.findOneAndUpdate(
			{ token: input.token },
			update,
			{
				returnDocument: "after",
			}
		).lean<TokenRow>();
	}
	if (!row) {
		throw new Error("registerPushToken: upsert returned nothing");
	}
	if (sessionId) {
		// Push is on again on this phone: forget the removal of its older token.
		await PushTokenModel.deleteMany(removedPhones(caller));
	}
	const surplus = await PushTokenModel.find({ removedAt: null, userId: owner })
		.sort({ lastUsedAt: -1, _id: -1 })
		.skip(MAX_PUSH_TOKENS_PER_USER)
		.select({ _id: 1 })
		.lean();
	let evicted = 0;
	if (surplus.length > 0) {
		const result = await PushTokenModel.deleteMany({
			_id: { $in: surplus.map((s) => s._id) },
			userId: owner,
		});
		evicted = result.deletedCount;
	}
	return { device: toPushTokenDto(row), evicted };
}

/** The user's devices, most recently used first. */
export async function listPushTokens(userId: string): Promise<PushTokenDto[]> {
	const rows = await PushTokenModel.find({ removedAt: null, userId })
		.sort({ lastUsedAt: -1, _id: -1 })
		.limit(MAX_PUSH_TOKENS_PER_USER)
		.lean<TokenRow[]>();
	return rows.map(toPushTokenDto);
}

/**
 * Remove one of the caller's devices by token (sign-out on the device) or by
 * device id (settings list). Never touches another user's rows. A phone removed
 * from another device is marked instead of deleted: it is still signed in, and
 * would add itself again on its next start.
 */
export async function removePushToken(
	{ sessionId, userId }: PushTokenOwner,
	tokenOrId: string
): Promise<boolean> {
	if (!isObjectIdString(tokenOrId)) {
		const signedOut = await PushTokenModel.deleteOne({
			token: tokenOrId,
			userId,
		});
		return signedOut.deletedCount > 0;
	}
	const _id = new mongoose.Types.ObjectId(tokenOrId);
	if (sessionId) {
		// This phone itself: the app remembers that push is off here.
		const own = await PushTokenModel.deleteOne({ _id, sessionId, userId });
		if (own.deletedCount > 0) {
			return true;
		}
	}
	const marked = await PushTokenModel.updateOne(
		{ _id, removedAt: null, userId },
		{ $set: { removedAt: new Date() } }
	);
	return marked.modifiedCount > 0;
}
