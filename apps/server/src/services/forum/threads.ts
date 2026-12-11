// Threads: create/edit/delete, moderation, views and subscriptions (legacy
// forum.php new_thread / submit_edits, delete_thread.php, load_thread.php
// view counting, subscribe_thread.php). Feeds live in ./feeds, the detail
// view in ./detail, reactions in ./reactions, the reindex job in ./maintenance.
import type { CreateThreadResponse } from "@hype/contracts/forum";
import {
	ActivityModel,
	FORUM_DELETED,
	FORUM_MAX_TAGS,
	FORUM_SCORE,
	ForumSubscriptionModel,
	ForumTagModel,
	ForumThreadModel,
	ForumViewModel,
	PollModel,
	PollOptionModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { ForumError, isDuplicateKey, threadNotFound } from "./errors";
import type { ClientSession, ObjectId } from "./mongo";
import { Types } from "./mongo";
import { publicUrl, relayToDiscord, threadHref } from "./notify";
import { forumDeleteAction, forumDeletedFields } from "./removal";
import { claimDailyForumReward } from "./rewards";
import type { ThreadDoc, Viewer } from "./shared";
import { findThread, isAdmin, isMod, resolveTagIds } from "./shared";

/* ------------------------------ create / edit ----------------------------- */

export interface PollInput {
	length: number;
	options: string[];
	question: string;
}

export interface ThreadInput {
	locked?: boolean;
	message: string;
	pinned?: boolean;
	poll?: PollInput | null;
	tagIds: string[];
	title: string;
}

function assertLockPin(viewer: Viewer, input: Partial<ThreadInput>) {
	if ((input.locked || input.pinned) && !isAdmin(viewer)) {
		// Legacy accepted lockThread/pinThread from anyone (UI-hidden only).
		throw new ForumError(
			403,
			"FORBIDDEN",
			"Only admins can lock or pin threads."
		);
	}
}

export async function createThread(
	viewer: Viewer & { steamId: string },
	input: ThreadInput
): Promise<CreateThreadResponse> {
	assertLockPin(viewer, input);
	const tagIds = await resolveTagIds(input.tagIds, FORUM_MAX_TAGS);
	const userId = new Types.ObjectId(viewer.id);
	const result = await withTransaction(async (session) => {
		const now = new Date();
		const threadId = new Types.ObjectId();
		let pollId: ObjectId | undefined;
		if (input.poll) {
			pollId = new Types.ObjectId();
			await PollModel.create(
				[
					{
						_id: pollId,
						createdAt: now,
						length: input.poll.length,
						question: input.poll.question,
						steamId: viewer.steamId,
						threadId,
						userId,
					},
				],
				{ session }
			);
			await PollOptionModel.insertMany(
				input.poll.options.map((name, position) => ({
					name,
					pollId,
					position,
				})),
				{ session }
			);
		}
		await ForumThreadModel.create(
			[
				{
					_id: threadId,
					authorId: userId,
					createdAt: now,
					lastActivityAt: now,
					locked: Boolean(input.locked),
					message: input.message,
					pinned: Boolean(input.pinned),
					pollId,
					steamId: viewer.steamId,
					tagIds,
					title: input.title,
				},
			],
			{ session }
		);
		if (tagIds.length > 0) {
			await ForumTagModel.insertMany(
				tagIds.map((categoryId) => ({ categoryId, threadId })),
				{ session }
			);
		}
		// Creator auto-subscribed (legacy).
		await ForumSubscriptionModel.create([{ threadId, userId }], { session });
		await ActivityModel.create(
			[
				{
					actorId: userId,
					payload: { title: input.title },
					refId: String(threadId),
					refType: "ForumThread",
					type: "forum.thread",
				},
			],
			{ session }
		);
		const reward = await claimDailyForumReward(userId, "forumThread", {
			refId: String(threadId),
			session,
		});
		return { id: String(threadId), reward };
	});
	relayToDiscord(`New Forum Thread ${publicUrl(threadHref(result.id))}`);
	return result;
}

/** Author-only edit (legacy submit_edits); lock/pin only for admins. */
export async function editThread(
	viewer: Viewer,
	param: string,
	input: ThreadInput
): Promise<{ id: string }> {
	const thread = await findThread(param);
	if (String(thread.authorId) !== viewer.id) {
		throw new ForumError(
			403,
			"FORBIDDEN",
			"You can only edit your own threads."
		);
	}
	const admin = isAdmin(viewer);
	if (!admin && (input.locked !== undefined || input.pinned !== undefined)) {
		const changed =
			(input.locked !== undefined && input.locked !== thread.locked) ||
			(input.pinned !== undefined && input.pinned !== thread.pinned);
		if (changed) {
			throw new ForumError(
				403,
				"FORBIDDEN",
				"Only admins can lock or pin threads."
			);
		}
	}
	const tagIds = await resolveTagIds(input.tagIds, FORUM_MAX_TAGS);
	await withTransaction(async (session) => {
		const set: Record<string, unknown> = {
			editedAt: new Date(),
			message: input.message,
			tagIds,
			title: input.title,
		};
		if (admin && input.locked !== undefined) {
			set.locked = input.locked;
		}
		if (admin && input.pinned !== undefined) {
			set.pinned = input.pinned;
		}
		const updated = await ForumThreadModel.updateOne(
			{
				_id: thread._id,
				authorId: thread.authorId,
				deleted: FORUM_DELETED.none,
			},
			{ $set: set },
			{ session }
		);
		if (updated.matchedCount !== 1) {
			throw threadNotFound();
		}
		await ForumTagModel.deleteMany({ threadId: thread._id }, { session });
		if (tagIds.length > 0) {
			await ForumTagModel.insertMany(
				tagIds.map((categoryId) => ({ categoryId, threadId: thread._id })),
				{ session }
			);
		}
	});
	return { id: String(thread._id) };
}

/** Admin lock / pin (legacy: master/root/admin checkboxes). Records who changed it. */
export async function moderateThread(
	param: string,
	input: { locked?: boolean; pinned?: boolean },
	moderator: StaffActor
): Promise<{ locked: boolean; pinned: boolean }> {
	const thread = await findThread(param);
	const set: Record<string, boolean | Date | string> = {
		moderatedAt: new Date(),
		moderatedById: String(moderator.id),
	};
	if (input.locked !== undefined) {
		set.locked = input.locked;
	}
	if (input.pinned !== undefined) {
		set.pinned = input.pinned;
	}
	const updated = await ForumThreadModel.findOneAndUpdate(
		{ _id: thread._id },
		{ $set: set },
		{ returnDocument: "after" }
	).lean<ThreadDoc>();
	const changes = Object.entries(input)
		.filter(([, v]) => v !== undefined)
		.map(([k, v]) => `${k}=${v}`)
		.join(", ");
	await logStaffAction(
		moderator,
		`moderated forum thread ${String(thread._id)} (${changes || "no change"})`
	);
	return {
		locked: Boolean(updated?.locked),
		pinned: Boolean(updated?.pinned),
	};
}

/**
 * Soft delete: author → 1 ("The author has deleted this thread."), staff → 2
 * (records the staff member and writes the staff log as `staff`). A `reason`
 * marks a staff console removal: always 2, the reason is stored and logged.
 */
export async function deleteThread(
	viewer: Viewer,
	param: string,
	staff?: StaffActor,
	options: { reason?: string } = {}
): Promise<{ deleted: number }> {
	const thread = await findThread(param);
	const asStaff = options.reason !== undefined && isMod(viewer);
	let deleted: number;
	if (String(thread.authorId) === viewer.id && !asStaff) {
		deleted = FORUM_DELETED.author;
	} else if (isMod(viewer)) {
		deleted = FORUM_DELETED.admin;
	} else {
		throw new ForumError(
			403,
			"FORBIDDEN",
			"You can only delete your own threads."
		);
	}
	const byStaff = deleted === FORUM_DELETED.admin;
	await withTransaction(async (session) => {
		const res = await ForumThreadModel.updateOne(
			{ _id: thread._id, deleted: FORUM_DELETED.none },
			{ $set: forumDeletedFields(viewer, deleted, options.reason) },
			{ session }
		);
		if (res.modifiedCount !== 1) {
			throw threadNotFound();
		}
		if (byStaff) {
			await logStaffAction(
				staff ?? { id: viewer.id, name: viewer.id, steamId: viewer.steamId },
				forumDeleteAction(
					`forum thread ${String(thread._id)} by "${thread.steamId}"`,
					options.reason
				),
				{ session }
			);
		}
	});
	return { deleted };
}

/* ------------------------- views / subscriptions -------------------------- */

/** First view by a signed-in user: +1 view, +5 trending score (legacy load_thread). */
export async function recordView(
	viewer: Viewer,
	param: string
): Promise<{ counted: boolean }> {
	const thread = await findThread(param);
	try {
		return await withTransaction(async (session) => {
			await ForumViewModel.create(
				[{ threadId: thread._id, userId: new Types.ObjectId(viewer.id) }],
				{ session }
			);
			await ForumThreadModel.updateOne(
				{ _id: thread._id },
				{ $inc: { score: FORUM_SCORE.view, viewCount: 1 } },
				{ session }
			);
			return { counted: true };
		});
	} catch (error) {
		if (isDuplicateKey(error)) {
			return { counted: false };
		}
		throw error;
	}
}

export async function ensureSubscribed(
	threadId: ObjectId,
	userId: ObjectId,
	session?: ClientSession | null
): Promise<void> {
	await ForumSubscriptionModel.updateOne(
		{ threadId, userId },
		{ $setOnInsert: { createdAt: new Date(), threadId, userId } },
		{ session: session ?? undefined, upsert: true }
	);
}

/**
 * Toggle (legacy subscribe_thread.php → 'subscribed' | 'unsubscribed'), or set
 * an explicit state when `desired` is given (PUT — safe to retry).
 */
export async function toggleSubscription(
	viewer: Viewer,
	param: string,
	desired?: boolean
): Promise<{ subscribed: boolean }> {
	const thread = await findThread(param);
	const userId = new Types.ObjectId(viewer.id);
	if (desired !== true) {
		const removed = await ForumSubscriptionModel.deleteOne({
			threadId: thread._id,
			userId,
		});
		if (desired === false || removed.deletedCount > 0) {
			return { subscribed: false };
		}
	}
	try {
		await ensureSubscribed(thread._id, userId);
	} catch (error) {
		if (!isDuplicateKey(error)) {
			throw error;
		}
	}
	return { subscribed: true };
}
