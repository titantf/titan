// Threads: create/edit/delete, moderation and views (legacy
// forum.php new_thread / submit_edits, delete_thread.php, load_thread.php
// view counting). Feeds live in ./feeds, the detail view in ./detail,
// subscriptions in ./notify-level, reactions in ./reactions, the reindex job
// in ./maintenance.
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
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { newlyMentionedUserIds } from "../core/mention-links";
import { blockersAmong } from "../social/block-checks";
import { assertItemsShareable } from "../social/item-share";
import {
	renameThing,
	shareThings,
	withdrawThing,
} from "../social/moment-events-site";
import { recordRevision } from "../social/revisions";
import { announceLater } from "../vote-notices/announce";
import { assertNotArchived } from "./archive";
import { authorOf, loadAuthors } from "./authors";
import { notifyCategoryWatchers } from "./category-watch";
import { ForumError, isDuplicateKey, threadNotFound } from "./errors";
import { type ClientSession, type ObjectId, Types } from "./mongo";
import { notifyForum, postThreadToDiscord } from "./notify";
import { createPoll, type PollInput } from "./poll-store";
import { withoutQuotes } from "./quoted";
import {
	dropNotices,
	forumDeleteAction,
	forumDeletedFields,
	removalXp,
	tellRemoved,
	threadUpdateLog,
} from "./removal";
import { claimDailyForumReward } from "./rewards";
import {
	findThread,
	isAdmin,
	isMod,
	resolveTagIds,
	type ThreadDoc,
	type Viewer,
} from "./shared";

/* ------------------------------ create / edit ----------------------------- */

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

/** Threads a player posts at the same moment all update one feed post. */
const THREAD_TX = { maxRetries: 30 };

export async function createThread(
	viewer: Viewer & { steamId: string },
	input: ThreadInput
): Promise<CreateThreadResponse> {
	assertLockPin(viewer, input);
	await assertItemsShareable(viewer.id, input.message);
	const tagIds = await resolveTagIds(input.tagIds, FORUM_MAX_TAGS);
	const userId = new Types.ObjectId(viewer.id);
	const result = await withTransaction(async (session) => {
		const now = new Date();
		const threadId = new Types.ObjectId();
		const pollId = input.poll
			? await createPoll(
					input.poll,
					{ createdAt: now, steamId: viewer.steamId, threadId, userId },
					session
				)
			: undefined;
		if (pollId) {
			await announceLater("forum-poll", pollId, session);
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
		const about = { id: String(threadId), name: input.title };
		await shareThings("thread_new", userId, [about], { session });
		return { id: String(threadId), reward };
	}, THREAD_TX);
	const authorName = authorOf(await loadAuthors([userId]), userId).name;
	postThreadToDiscord({
		authorName,
		id: result.id,
		message: input.message,
		title: input.title,
	});
	const mentioned = await notifyThreadMentions({
		authorId: userId,
		authorName: () => authorName,
		text: input.message,
		threadId: result.id,
	});
	await notifyCategoryWatchers({
		authorId: userId,
		authorName,
		poll: Boolean(input.poll),
		// Told about it already, once is enough.
		skip: mentioned,
		tagIds,
		threadId: result.id,
		title: input.title,
	});
	return result;
}

/**
 * Players a thread mentions hear about it once (#770): when it is posted,
 * and after an edit only the ones the edit adds. A name in a quoted line is
 * not a mention by the author (#4476). The forum is public, so anyone
 * mentioned may read it. Returns who was told.
 */
async function notifyThreadMentions(opts: {
	authorId: ObjectId;
	authorName: () => string | Promise<string>;
	previous?: string;
	text: string;
	threadId: ObjectId | string;
}): Promise<ObjectId[]> {
	const ids = await newlyMentionedUserIds(
		withoutQuotes(opts.text),
		withoutQuotes(opts.previous ?? "")
	);
	// Nobody who blocked the author is told (#216).
	const blockers = await blockersAmong(opts.authorId, ids);
	const recipients = ids.filter(
		(id) => String(id) !== String(opts.authorId) && !blockers.has(String(id))
	);
	if (recipients.length === 0) {
		return [];
	}
	const name = await opts.authorName();
	await notifyForum(
		recipients.map((recipientId) => ({
			message: `${name} has mentioned you in a forum thread.`,
			recipientId,
			senderId: opts.authorId,
			threadId: opts.threadId,
			title: "New Mention",
			type: "forum.mention",
		}))
	);
	return recipients;
}

/**
 * Admins edit any thread from its page (#1172); the staff log records it. The
 * author edits their own until it is locked, as replies (#4219).
 */
function assertMayEdit(thread: ThreadDoc, viewer: Viewer) {
	if (isAdmin(viewer)) {
		return;
	}
	if (String(thread.authorId) !== viewer.id) {
		throw new ForumError(
			403,
			"FORBIDDEN",
			"You can only edit your own threads."
		);
	}
	if (thread.locked) {
		throw new ForumError(
			403,
			"THREAD_LOCKED",
			"This thread is locked. It can no longer be edited."
		);
	}
}

/** Without `tagIds` a thread keeps the categories it has now. */
type ThreadEdit = Omit<ThreadInput, "tagIds"> & { tagIds?: string[] };

/** The category rows of an edited thread; without `tagIds` they stay. */
async function replaceTagRows(
	threadId: ThreadDoc["_id"],
	tagIds: Awaited<ReturnType<typeof resolveTagIds>> | undefined,
	session: ClientSession
) {
	if (!tagIds) {
		return;
	}
	await ForumTagModel.deleteMany({ threadId }, { session });
	if (tagIds.length > 0) {
		await ForumTagModel.insertMany(
			tagIds.map((categoryId) => ({ categoryId, threadId })),
			{ session }
		);
	}
}

/** Author-only edit (legacy submit_edits); lock/pin only for admins. */
export async function editThread(
	viewer: Viewer,
	param: string,
	input: ThreadEdit,
	staff?: StaffActor
): Promise<{ id: string }> {
	const thread = await findThread(param);
	assertNotArchived(thread);
	const admin = isAdmin(viewer);
	const own = String(thread.authorId) === viewer.id;
	assertMayEdit(thread, viewer);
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
	await assertItemsShareable(viewer.id, input.message, thread.message ?? "");
	const tagIds =
		input.tagIds && (await resolveTagIds(input.tagIds, FORUM_MAX_TAGS));
	await withTransaction(async (session) => {
		// Keeps the replaced title and text (#908). Tags, lock and pin are no
		// edit of the text, and a quick fix adds no "Edited" label.
		const rewritten =
			input.title !== thread.title || input.message !== thread.message;
		const quick = rewritten
			? (
					await recordRevision({
						authorId: thread.authorId,
						createdAt: thread.createdAt,
						editorId: viewer.id,
						message: thread.message ?? "",
						session,
						targetId: thread._id,
						targetType: "thread",
						title: thread.title,
					})
				).quick
			: true;
		const set: Record<string, unknown> = {
			...(quick ? {} : { editedAt: new Date() }),
			message: input.message,
			...(tagIds ? { tagIds } : {}),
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
		await replaceTagRows(thread._id, tagIds, session);
		if (input.title !== thread.title) {
			const about = { id: String(thread._id), name: input.title };
			await renameThing("thread_new", thread.authorId, about, session);
		}
	});
	if (!own && staff) {
		await logStaffAction(staff, `edited forum thread ${String(thread._id)}`);
	}
	await notifyThreadMentions({
		authorId: thread.authorId,
		authorName: async () =>
			authorOf(await loadAuthors([thread.authorId]), thread.authorId).name,
		previous: thread.message ?? "",
		text: input.message,
		threadId: thread._id,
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
	const patch: typeof input = {};
	for (const key of ["locked", "pinned"] as const) {
		const before = Boolean(thread[key]);
		if (input[key] !== undefined && input[key] !== before) {
			patch[key] = before;
		}
	}
	await logStaffAction(
		moderator,
		`moderated forum thread ${String(thread._id)} (${changes || "no change"})`,
		{ on: threadUpdateLog(String(thread._id), patch) }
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
		const id = String(thread._id);
		await withdrawThing("thread_new", thread.authorId, id, session);
		await dropNotices(thread._id, session);
		if (byStaff) {
			await logStaffAction(
				staff ?? { id: viewer.id, name: viewer.id, steamId: viewer.steamId },
				forumDeleteAction(
					`forum thread ${String(thread._id)} by "${thread.steamId}"`,
					options.reason
				),
				{
					on: { target: `thread:${id}`, undo: { id, kind: "thread" } },
					session,
				}
			);
			await tellRemoved(
				viewer,
				{
					authorId: thread.authorId,
					threadId: thread._id,
					threadTitle: thread.title,
				},
				session
			);
		}
	});
	await removalXp(viewer, deleted, "forum_thread", thread);
	return { deleted };
}

/* ---------------------------------- views --------------------------------- */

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
