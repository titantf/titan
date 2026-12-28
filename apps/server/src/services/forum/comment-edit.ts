// Editing a forum comment or reply (#908): its author, or an admin as on
// threads. The replaced text stays in the edit history; an admin's edit of
// someone else's comment is marked there and written to the staff log.
import type { ForumComment } from "@hype/contracts/forum";
import { FORUM_DELETED, ForumCommentModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { newlyMentionedUserIds } from "../core/mention-links";
import { blockersAmong } from "../social/block-checks";
import { assertItemsShareable } from "../social/item-share";
import { recordRevision } from "../social/revisions";
import { assertNotArchived } from "./archive";
import { authorOf, loadAuthors } from "./authors";
import { type CommentDoc, hydrate, mayEditComment } from "./comment-dto";
import { findComment } from "./comment-likes";
import { commentNotFound, ForumError } from "./errors";
import { notifyForum } from "./notify";
import { withoutQuotes } from "./quoted";
import { findThread, isAdmin, type Viewer } from "./shared";

/** Players the edit adds a mention of hear about it, the others not again. */
async function notifyAdded(before: CommentDoc, message: string) {
	// A name in a quote was told about it the first time, as in a new reply.
	const ids = await newlyMentionedUserIds(
		withoutQuotes(message),
		withoutQuotes(before.message)
	);
	const blockers = await blockersAmong(before.authorId, ids);
	const recipients = ids.filter(
		(id) => String(id) !== String(before.authorId) && !blockers.has(String(id))
	);
	if (recipients.length === 0) {
		return;
	}
	const authors = await loadAuthors([before.authorId]);
	const { name } = authorOf(authors, before.authorId);
	await notifyForum(
		recipients.map((recipientId) => ({
			commentId: before._id,
			message: `${name} has mentioned you in a forum comment.`,
			recipientId,
			senderId: before.authorId,
			threadId: before.threadId,
			title: "New Mention",
			type: "forum.mention",
		}))
	);
}

export async function editComment(
	viewer: Viewer,
	id: string,
	content: string,
	staff?: StaffActor
): Promise<ForumComment> {
	const message = content.trim();
	if (!message) {
		throw new ForumError(400, "EMPTY_COMMENT", "You cannot post nothing!");
	}
	const before = await findComment(id);
	const own = String(before.authorId) === viewer.id;
	if (!(own || isAdmin(viewer))) {
		throw new ForumError(
			403,
			"FORBIDDEN",
			"You can only edit your own comments."
		);
	}
	const thread = await findThread(String(before.threadId));
	assertNotArchived(thread);
	if (!mayEditComment(before, thread, viewer)) {
		throw new ForumError(
			403,
			"THREAD_LOCKED",
			"This thread is locked. Its comments can no longer be edited."
		);
	}
	if (message !== before.message) {
		await assertItemsShareable(viewer.id, message, before.message);
		await withTransaction(async (session) => {
			const { quick } = await recordRevision({
				authorId: before.authorId,
				createdAt: before.createdAt,
				editorId: viewer.id,
				message: before.message,
				session,
				targetId: before._id,
				targetType: "reply",
			});
			const res = await ForumCommentModel.updateOne(
				{ _id: before._id, deleted: FORUM_DELETED.none },
				{ $set: { message, ...(quick ? {} : { editedAt: new Date() }) } },
				{ session }
			);
			if (res.matchedCount !== 1) {
				throw commentNotFound();
			}
			if (!own) {
				await logStaffAction(
					staff ?? { id: viewer.id, name: viewer.id, steamId: viewer.steamId },
					`edited forum comment ${String(before._id)} by "${before.steamId}" in thread ${String(thread._id)}`,
					{ session }
				);
			}
		});
		await notifyAdded(before, message);
	}
	const [comment] = await hydrate(
		[await findComment(String(before._id))],
		viewer,
		thread
	);
	if (!comment) {
		throw commentNotFound();
	}
	return comment;
}
