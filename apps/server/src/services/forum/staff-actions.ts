// Staff console actions on the forum: remove and restore threads and
// replies (with a reason), and pin, lock or re-categorise a thread.
import type {
	StaffReplyRow,
	StaffThreadPatch,
	StaffThreadRow,
} from "@hype/contracts/staff-content";
import {
	FORUM_DELETED,
	FORUM_MAX_TAGS,
	ForumCategoryModel,
	ForumCommentModel,
	ForumTagModel,
	ForumThreadModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction } from "../admin/logs";
import { adminXpRemovalRestored } from "../admin-xp/hooks-site";
import {
	alreadyRemoved,
	assertCanModerateAuthor,
	assertCanUndoRemoval,
	assertRestorable,
	authorRole,
	StaffContentError,
	type StaffModerator,
} from "../staff-content/shared";
import { deleteComment } from "./comments";
import { commentNotFound, threadNotFound } from "./errors";
import { settleLastActivity } from "./last-activity";
import type { ObjectId } from "./mongo";
import { threadUpdateLog } from "./removal";
import { findThread, resolveTagIds, type Viewer } from "./shared";
import {
	getStaffReplyRow,
	getStaffThreadRow,
	type ReplyDoc,
} from "./staff-lists";
import { deleteThread } from "./threads";

const viewerOf = (actor: StaffModerator): Viewer => ({
	id: String(actor.id),
	role: actor.role,
	steamId: actor.steamId,
});

const authorOf = async (authorId: ObjectId) => ({
	id: String(authorId),
	role: await authorRole(authorId),
});

const RESTORE = {
	$set: { deleted: FORUM_DELETED.none },
	$unset: { deletedAt: 1, deletedById: 1, deletedReason: 1 },
} as const;

/* --------------------------------- threads -------------------------------- */

/**
 * `POST /api/forum/staff/threads/:id/remove`: deleted = 2 through the same
 * delete service as the site, with the reason. Refuses the actor's own
 * thread, a thread of an equal or higher role (root excepted) and a thread
 * that is already removed (409 ALREADY_REMOVED).
 */
export async function staffRemoveThread(
	actor: StaffModerator,
	id: string,
	reason: string
): Promise<StaffThreadRow> {
	const thread = await findThread(id, { includeDeleted: true });
	if ((thread.deleted ?? FORUM_DELETED.none) !== FORUM_DELETED.none) {
		throw alreadyRemoved();
	}
	assertCanModerateAuthor(
		actor,
		await authorOf(thread.authorId),
		"This is your thread. Delete it on the site instead."
	);
	await deleteThread(viewerOf(actor), String(thread._id), actor, { reason });
	return getStaffThreadRow(String(thread._id), actor);
}

/**
 * `POST /api/forum/staff/threads/:id/restore`: only a staff removal comes
 * back (a thread deleted by its author answers 409 REMOVED_BY_AUTHOR). Same
 * role rule as removing; a removal by a higher role is not undone by a lower one.
 */
export async function staffRestoreThread(
	actor: StaffModerator,
	id: string,
	reason: string
): Promise<StaffThreadRow> {
	const thread = await findThread(id, { includeDeleted: true });
	assertRestorable(thread.deleted);
	assertCanModerateAuthor(
		actor,
		await authorOf(thread.authorId),
		"This is your thread. Ask another staff member to restore it."
	);
	assertCanUndoRemoval(actor, await authorRole(thread.deletedById));
	await withTransaction(async (session) => {
		const res = await ForumThreadModel.updateOne(
			{ _id: thread._id, deleted: FORUM_DELETED.admin },
			RESTORE,
			{ session }
		);
		if (res.modifiedCount !== 1) {
			throw new StaffContentError(409, "NOT_REMOVED", "This is not removed.");
		}
		await logStaffAction(
			actor,
			`restored forum thread ${String(thread._id)} by "${thread.steamId}" (removed by staff -> visible) reason: ${reason}`,
			{ on: { target: `thread:${String(thread._id)}` }, session }
		);
	});
	// The removal was wrong: its admin XP goes back (#1164).
	await adminXpRemovalRestored("forum_thread", thread._id);
	return getStaffThreadRow(String(thread._id), actor);
}

/** Names of categories for the staff log ("Help, Trading"; "none" when empty). */
async function categoryNames(ids: string[]): Promise<Map<string, string>> {
	const docs = await ForumCategoryModel.find({ _id: { $in: ids } })
		.select({ name: 1 })
		.lean<{ _id: ObjectId; name: string }[]>();
	return new Map(docs.map((d) => [String(d._id), d.name]));
}

const listNames = (ids: string[], names: Map<string, string>) =>
	ids.length > 0 ? ids.map((id) => names.get(id) ?? id).join(", ") : "none";

/**
 * `PATCH /api/forum/staff/threads/:id` { archived?, pinned?, locked?, tagIds? }: staff
 * moderation of a visible thread (a removed one answers 409 THREAD_REMOVED).
 * Only what really changes is written; the staff log gets before and after,
 * and the reason when the change is an undo from that log.
 */
export async function staffUpdateThread(
	actor: StaffModerator,
	id: string,
	patch: StaffThreadPatch,
	reason?: string
): Promise<StaffThreadRow> {
	const thread = await findThread(id, { includeDeleted: true });
	if ((thread.deleted ?? FORUM_DELETED.none) !== FORUM_DELETED.none) {
		throw new StaffContentError(
			409,
			"THREAD_REMOVED",
			"This thread is removed. Restore it first."
		);
	}
	const set: Record<string, unknown> = {};
	const changes: string[] = [];
	// The values this replaces, to undo it from the staff log.
	const previous: StaffThreadPatch = {};
	for (const key of ["pinned", "locked"] as const) {
		const next = patch[key];
		const before = Boolean(thread[key]);
		if (next !== undefined && next !== before) {
			set[key] = next;
			previous[key] = before;
			changes.push(`${key}: ${before} -> ${next}`);
		}
	}
	// Archive (#451): read-only and off the main feeds; false brings it back.
	const unset: Record<string, 1> = {};
	if (
		patch.archived !== undefined &&
		patch.archived !== Boolean(thread.archivedAt)
	) {
		if (patch.archived) {
			set.archivedAt = new Date();
			set.archivedById = String(actor.id);
		} else {
			set.unarchivedAt = new Date();
			unset.archivedAt = 1;
			unset.archivedById = 1;
		}
		previous.archived = !patch.archived;
		changes.push(`archived: ${!patch.archived} -> ${patch.archived}`);
	}
	let tagIds: ObjectId[] | null = null;
	if (patch.tagIds) {
		const next = await resolveTagIds(patch.tagIds, FORUM_MAX_TAGS);
		const before = (thread.tagIds ?? []).map(String);
		const after = next.map(String);
		if ([...before].sort().join() !== [...after].sort().join()) {
			tagIds = next;
			set.tagIds = next;
			previous.tagIds = before;
			const names = await categoryNames([...before, ...after]);
			changes.push(
				`categories: ${listNames(before, names)} -> ${listNames(after, names)}`
			);
		}
	}
	await withTransaction(async (session) => {
		if (changes.length > 0) {
			const res = await ForumThreadModel.updateOne(
				{ _id: thread._id, deleted: FORUM_DELETED.none },
				{
					$set: {
						...set,
						moderatedAt: new Date(),
						moderatedById: String(actor.id),
					},
					...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
				},
				{ session }
			);
			if (res.matchedCount !== 1) {
				throw threadNotFound();
			}
		}
		if (tagIds) {
			await ForumTagModel.deleteMany({ threadId: thread._id }, { session });
			if (tagIds.length > 0) {
				await ForumTagModel.insertMany(
					tagIds.map((categoryId) => ({ categoryId, threadId: thread._id })),
					{ session }
				);
			}
		}
		await logStaffAction(
			actor,
			`updated forum thread ${String(thread._id)} by "${thread.steamId}" (${changes.join(", ") || "no change"})${reason ? ` reason: ${reason}` : ""}`,
			{ on: threadUpdateLog(String(thread._id), previous), session }
		);
	});
	return getStaffThreadRow(String(thread._id), actor);
}

/* --------------------------------- replies -------------------------------- */

async function loadReply(id: string): Promise<ReplyDoc> {
	const reply = await ForumCommentModel.findById(id).lean<ReplyDoc>();
	if (!reply) {
		throw commentNotFound();
	}
	return reply;
}

/** `POST /api/forum/staff/replies/:id/remove`: same rules as a thread. */
export async function staffRemoveReply(
	actor: StaffModerator,
	id: string,
	reason: string
): Promise<StaffReplyRow> {
	const reply = await loadReply(id);
	if ((reply.deleted ?? FORUM_DELETED.none) !== FORUM_DELETED.none) {
		throw alreadyRemoved();
	}
	assertCanModerateAuthor(
		actor,
		await authorOf(reply.authorId),
		"This is your reply. Delete it on the site instead."
	);
	await deleteComment(viewerOf(actor), id, actor, { reason });
	return getStaffReplyRow(id, actor);
}

/**
 * `POST /api/forum/staff/replies/:id/restore`: same rules as a thread. A
 * restored top-level reply counts again on its thread (the delete took it
 * off the counter).
 */
export async function staffRestoreReply(
	actor: StaffModerator,
	id: string,
	reason: string
): Promise<StaffReplyRow> {
	const reply = await loadReply(id);
	assertRestorable(reply.deleted);
	assertCanModerateAuthor(
		actor,
		await authorOf(reply.authorId),
		"This is your reply. Ask another staff member to restore it."
	);
	assertCanUndoRemoval(actor, await authorRole(reply.deletedById));
	await withTransaction(async (session) => {
		const res = await ForumCommentModel.updateOne(
			{ _id: reply._id, deleted: FORUM_DELETED.admin },
			RESTORE,
			{ session }
		);
		if (res.modifiedCount !== 1) {
			throw new StaffContentError(409, "NOT_REMOVED", "This is not removed.");
		}
		if (!reply.parentId) {
			await ForumThreadModel.updateOne(
				{ _id: reply.threadId },
				{ $inc: { commentCount: 1 } },
				{ session }
			);
		}
		await settleLastActivity(reply.threadId, session);
		await logStaffAction(
			actor,
			`restored forum comment ${String(reply._id)} by "${reply.steamId}" in thread ${String(reply.threadId)} (removed by staff -> visible) reason: ${reason}`,
			{ on: { target: `reply:${String(reply._id)}` }, session }
		);
	});
	// The removal was wrong: its admin XP goes back (#1164).
	await adminXpRemovalRestored("forum_comment", reply._id);
	return getStaffReplyRow(id, actor);
}
