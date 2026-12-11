// Every player follows the owner of titan.tf, the way new accounts on some
// networks start out following the founder. The follow is added once per
// player, without a notification (the owner would get one per player), and
// counts like any other follow: it shows in Following, and a player may
// unfollow. Players are walked in profile `_id` order from a stored cursor,
// so a player who unfollowed is never made to follow again, and players the
// legacy import or a first sign-in adds later are picked up by the next run.
import { FOLLOW_MAX } from "@hype/contracts/follows";
import {
	FollowModel,
	mongoose,
	OwnerFollowCursorModel,
	ProfileModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { MASTER_STEAM_ID } from "../core/badges";

type ObjectId = mongoose.Types.ObjectId;

/** The owner of titan.tf (OWNER_STEAM_ID); empty when unset, then nothing runs. */
export const OWNER_STEAM_ID = MASTER_STEAM_ID;

/** Profiles handled per batch. */
export const OWNER_FOLLOW_BATCH = 2000;

/**
 * Profiles younger than this wait for the next run. Ids made by two processes
 * at nearly the same moment are not strictly in order; waiting a minute means
 * the cursor never passes a profile that had not been written yet.
 */
export const OWNER_FOLLOW_SETTLE_MS = 60_000;

export interface OwnerFollowOptions {
	maxBatches?: number;
	now?: Date;
	ownerSteamId?: string;
	settleMs?: number;
	signal?: AbortSignal;
}

export interface OwnerFollowResult {
	added: number;
	/** Players left out because they already follow FOLLOW_MAX players. */
	atLimit: number;
	/** False when no profile has the owner's SteamID64 yet: nothing ran. */
	ownerFound: boolean;
	scanned: number;
}

/** Follower ids of `ids` that already follow FOLLOW_MAX players. */
async function atFollowLimit(ids: ObjectId[]): Promise<Set<string>> {
	const counts = await FollowModel.aggregate<{ _id: ObjectId; n: number }>([
		{ $match: { followerId: { $in: ids } } },
		{ $group: { _id: "$followerId", n: { $sum: 1 } } },
		{ $match: { n: { $gte: FOLLOW_MAX } } },
	]);
	return new Set(counts.map((c) => String(c._id)));
}

/**
 * Adds the owner follow for each id that lacks it; returns how many were
 * added. A follow the player made at the same moment is kept as it is.
 */
async function addOwnerFollows(
	followerIds: ObjectId[],
	ownerId: ObjectId,
	now: Date
): Promise<number> {
	if (followerIds.length === 0) {
		return 0;
	}
	const ops = followerIds.map((followerId) => ({
		updateOne: {
			filter: { followeeId: ownerId, followerId },
			update: { $setOnInsert: { createdAt: now } },
			upsert: true,
		},
	}));
	try {
		return (await FollowModel.bulkWrite(ops, { ordered: false })).upsertedCount;
	} catch (error) {
		const failed = error as {
			result?: { upsertedCount?: number };
			writeErrors?: unknown[];
		};
		if (failed.writeErrors?.every(isDuplicateKeyError)) {
			return failed.result?.upsertedCount ?? 0;
		}
		throw error;
	}
}

/**
 * Makes every player whose profile is newer than the cursor follow the owner,
 * batch by batch, and moves the cursor past them. Safe to run again at any
 * time: a run only touches profiles after the cursor.
 */
export async function followOwnerOfNewPlayers(
	options: OwnerFollowOptions = {}
): Promise<OwnerFollowResult> {
	const ownerSteamId = options.ownerSteamId ?? OWNER_STEAM_ID;
	const now = options.now ?? new Date();
	const result: OwnerFollowResult = {
		added: 0,
		atLimit: 0,
		ownerFound: false,
		scanned: 0,
	};
	if (!ownerSteamId) {
		return result;
	}
	const owner = await ProfileModel.findOne(
		{ steamId: ownerSteamId },
		{ userId: 1 }
	).lean<{ userId?: ObjectId }>();
	const ownerId = owner?.userId;
	if (!ownerId) {
		return result;
	}
	result.ownerFound = true;
	// Ids hold whole seconds: everything made up to the cutoff second is in.
	const settledSecond = Math.floor(
		(now.getTime() - (options.settleMs ?? OWNER_FOLLOW_SETTLE_MS)) / 1000
	);
	const before = mongoose.Types.ObjectId.createFromTime(settledSecond + 1);
	const cursor = await OwnerFollowCursorModel.findById(ownerSteamId, {
		lastProfileId: 1,
	}).lean<{ lastProfileId: ObjectId }>();
	let after = cursor?.lastProfileId ?? null;
	const maxBatches = options.maxBatches ?? 25;
	for (let batch = 0; batch < maxBatches; batch += 1) {
		if (options.signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: each batch starts after the last one's cursor
		const profiles = await ProfileModel.find(
			{ _id: after ? { $gt: after, $lt: before } : { $lt: before } },
			{ userId: 1 }
		)
			.sort({ _id: 1 })
			.limit(OWNER_FOLLOW_BATCH)
			.lean<{ _id: ObjectId; userId?: ObjectId }[]>();
		const last = profiles.at(-1);
		if (!last) {
			break;
		}
		// Imported profiles with no account yet are skipped; they cannot follow.
		const players = profiles
			.map((p) => p.userId)
			.filter((id): id is ObjectId => Boolean(id) && !id?.equals(ownerId));
		const full = await atFollowLimit(players);
		result.atLimit += full.size;
		result.added += await addOwnerFollows(
			players.filter((id) => !full.has(String(id))),
			ownerId,
			now
		);
		result.scanned += profiles.length;
		after = last._id;
		await OwnerFollowCursorModel.updateOne(
			{ _id: ownerSteamId },
			{ $set: { lastProfileId: after, updatedAt: now } },
			{ upsert: true }
		);
		if (profiles.length < OWNER_FOLLOW_BATCH) {
			break;
		}
	}
	return result;
}
