// Follows: one player follows another, like X. Following someone puts their
// posts in your Following feed; their profile says "Follows you" when they
// follow you. Two follows in opposite directions make friends (Titan Farm
// friend watering checks `friendsSince`). Following again keeps the first
// follow's date; unfollowing deletes it, so the friendship age starts over.
import { FOLLOW_MAX, type FollowStatus } from "@hype/contracts/follows";
import {
	FollowModel,
	type mongoose,
	NotificationModel,
	ProfileModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { logEvent } from "../../lib/request-log";
import { assertNotBlocked } from "./block-checks";
import { SocialError } from "./errors";
import { notify } from "./notify";
import { countUnfollows } from "./profile-insights/unfollows";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** One "followed you" notification per pair a day, however often they re-follow. */
export const FOLLOW_NOTICE_GAP_MS = 24 * 60 * 60 * 1000;

const opts = (session?: Session) => (session ? { session } : {});

/** The user behind a SteamID64. Throws PLAYER_NOT_FOUND. */
export async function userBySteamId(
	steamId: string,
	session?: Session
): Promise<{ steamId: string; userId: ObjectId }> {
	const profile = await ProfileModel.findOne(
		{ steamId },
		{ steamId: 1, userId: 1 },
		opts(session)
	).lean<{ steamId: string; userId?: ObjectId }>();
	if (!profile?.userId) {
		throw new SocialError(
			404,
			"PLAYER_NOT_FOUND",
			"No player with that Steam ID."
		);
	}
	return { steamId: profile.steamId, userId: profile.userId };
}

/** When `a` and `b` became friends (the later of the two follows), or null. */
export async function friendsSince(
	a: ObjectId,
	b: ObjectId,
	session?: Session
): Promise<Date | null> {
	const rows = await FollowModel.find(
		{
			$or: [
				{ followeeId: b, followerId: a },
				{ followeeId: a, followerId: b },
			],
		},
		{ createdAt: 1 },
		opts(session)
	).lean<{ createdAt: Date }[]>();
	if (rows.length < 2) {
		return null;
	}
	return new Date(Math.max(...rows.map((r) => r.createdAt.getTime())));
}

/** Friends of a user (follows both ways) with the date each friendship started. */
export async function mutualFriends(
	userId: ObjectId,
	limit = 200
): Promise<{ since: Date; userId: ObjectId }[]> {
	const following = await FollowModel.find(
		{ followerId: userId },
		{ createdAt: 1, followeeId: 1 }
	)
		.sort({ createdAt: -1, _id: -1 })
		.limit(FOLLOW_MAX)
		.lean<{ createdAt: Date; followeeId: ObjectId }[]>();
	if (following.length === 0) {
		return [];
	}
	const mine = new Map(
		following.map((f) => [String(f.followeeId), f.createdAt])
	);
	const back = await FollowModel.find(
		{
			followeeId: userId,
			followerId: { $in: following.map((f) => f.followeeId) },
		},
		{ createdAt: 1, followerId: 1 }
	).lean<{ createdAt: Date; followerId: ObjectId }[]>();
	return back
		.map((f) => {
			const out = mine.get(String(f.followerId)) ?? f.createdAt;
			return {
				since: new Date(Math.max(out.getTime(), f.createdAt.getTime())),
				userId: f.followerId,
			};
		})
		.sort((x, y) => x.since.getTime() - y.since.getTime())
		.slice(0, limit);
}

/** Everyone `userId` follows (newest FOLLOW_MAX), for the Following feed. */
export async function followeeIds(userId: ObjectId): Promise<ObjectId[]> {
	const rows = await FollowModel.find({ followerId: userId }, { followeeId: 1 })
		.sort({ createdAt: -1, _id: -1 })
		.limit(FOLLOW_MAX)
		.lean<{ followeeId: ObjectId }[]>();
	return rows.map((r) => r.followeeId);
}

export async function followStatus(
	viewerId: ObjectId,
	steamId: string
): Promise<FollowStatus> {
	const target = await userBySteamId(steamId);
	const rows = await FollowModel.find(
		{
			$or: [
				{ followeeId: target.userId, followerId: viewerId },
				{ followeeId: viewerId, followerId: target.userId },
			],
		},
		{ createdAt: 1, followerId: 1 }
	).lean<{ createdAt: Date; followerId: ObjectId }[]>();
	const following = rows.find((r) => r.followerId.equals(viewerId));
	const followedBy = rows.find((r) => r.followerId.equals(target.userId));
	return {
		followedBy: Boolean(followedBy),
		following: Boolean(following),
		mutualSince:
			following && followedBy
				? new Date(
						Math.max(
							following.createdAt.getTime(),
							followedBy.createdAt.getTime()
						)
					).toISOString()
				: null,
		steamId: target.steamId,
	};
}

/**
 * Tells `followeeId` that `followerId` followed them, at most once a day per
 * pair, so follow, unfollow, follow again does not spam the bell.
 */
async function noticeNewFollow(
	followerId: ObjectId,
	followeeId: ObjectId
): Promise<void> {
	const recent = await NotificationModel.exists({
		createdAt: { $gt: new Date(Date.now() - FOLLOW_NOTICE_GAP_MS) },
		recipientId: followeeId,
		senderId: followerId,
		type: "social.follow",
	});
	if (recent) {
		return;
	}
	const follower = await ProfileModel.findOne(
		{ userId: followerId },
		{ name: 1, steamId: 1 }
	).lean<{ name?: string; steamId: string }>();
	if (!follower) {
		return;
	}
	const back = await FollowModel.exists({
		followeeId: followerId,
		followerId: followeeId,
	});
	const name = follower.name || "A player";
	await notify([
		{
			message: back
				? `${name} followed you back. You are now friends.`
				: `${name} followed you.`,
			payload: { href: `/u/${follower.steamId}`, steamId: follower.steamId },
			recipientId: followeeId,
			senderId: followerId,
			title: "New Follower",
			type: "social.follow",
		},
	]);
}

const followLimitReached = () =>
	new SocialError(
		409,
		"FOLLOW_LIMIT",
		`You can follow at most ${FOLLOW_MAX} players.`
	);

/**
 * Adds the follow unless it exists; true when this call added it. The limit
 * is checked again after the insert, so follows sent at the same moment
 * cannot pass it together: the one that went over is taken back.
 */
async function addFollow(
	followerId: ObjectId,
	followeeId: ObjectId
): Promise<boolean> {
	const pair = { followeeId, followerId };
	if (await FollowModel.exists(pair)) {
		return false;
	}
	if ((await FollowModel.countDocuments({ followerId })) >= FOLLOW_MAX) {
		throw followLimitReached();
	}
	const inserted = await FollowModel.updateOne(
		pair,
		{ $setOnInsert: { createdAt: new Date() } },
		{ upsert: true }
	).then(
		(result) => result.upsertedCount === 1,
		(error: unknown) => {
			// A concurrent follow of the same player already inserted it.
			if (isDuplicateKeyError(error)) {
				return false;
			}
			throw error;
		}
	);
	if (
		inserted &&
		(await FollowModel.countDocuments({ followerId })) > FOLLOW_MAX
	) {
		await FollowModel.deleteOne(pair);
		throw followLimitReached();
	}
	return inserted;
}

/**
 * Follow (`following: true`) or unfollow a player. Idempotent: following
 * twice keeps the first follow and its date, and tells them only once.
 */
export async function setFollow(
	viewerId: ObjectId,
	steamId: string,
	following: boolean
): Promise<FollowStatus> {
	const target = await userBySteamId(steamId);
	if (target.userId.equals(viewerId)) {
		throw new SocialError(
			400,
			"CANNOT_FOLLOW_SELF",
			"You can't follow yourself."
		);
	}
	if (following) {
		// No follow across a block, either way (#216).
		await assertNotBlocked(viewerId, target.userId);
		if (await addFollow(viewerId, target.userId)) {
			// The follow stands even when the bell could not be written.
			await noticeNewFollow(viewerId, target.userId).catch((error: unknown) => {
				logEvent("warn", { action: "social.follow.notice_failed" }, error);
			});
		}
	} else {
		const removed = await FollowModel.findOneAndDelete({
			followeeId: target.userId,
			followerId: viewerId,
		}).lean();
		await countUnfollows(removed ? [removed] : []);
	}
	return await followStatus(viewerId, steamId);
}
