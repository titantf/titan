// The answer of a thread (#1238): one reply, at any depth, marked by the
// thread's author or by staff. The thread page pins it under the first post
// and the thread counts as solved while it has one.
import type { ForumComment } from "@hype/contracts/forum";
import { FORUM_DELETED, ForumCommentModel, ForumThreadModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { blockedIdsOf } from "../social/block-checks";
import { withFolds } from "../support/reported-comments";
import { assertNotArchived, NOT_ARCHIVED } from "./archive";
import { type CommentDoc, hydrate } from "./comment-dto";
import { findComment, isShown } from "./comment-likes";
import { commentNotFound, ForumError, threadNotFound } from "./errors";
import { type ClientSession, type ObjectId, Types } from "./mongo";
import { findThread, isMod, type ThreadDoc, type Viewer } from "./shared";

/** Clears the mark. */
const NO_ANSWER = {
	$unset: { answeredAt: 1, answeredById: 1, answerId: 1 },
} as const;

/** The author marks an answer while the thread is open, staff in a locked one too. */
export function mayAnswer(
	thread: Pick<ThreadDoc, "archivedAt" | "authorId" | "locked">,
	viewer: Viewer | null
): boolean {
	if (!viewer || thread.archivedAt) {
		return false;
	}
	return (
		isMod(viewer) || (String(thread.authorId) === viewer.id && !thread.locked)
	);
}

/** The thread's answer as the viewer may see it; null when there is none. */
export async function answerOf(
	thread: ThreadDoc,
	viewer: Viewer | null
): Promise<ForumComment | null> {
	if (!thread.answerId) {
		return null;
	}
	const [doc, blocked] = await Promise.all([
		ForumCommentModel.findOne({
			_id: thread.answerId,
			threadId: thread._id,
		}).lean<CommentDoc>(),
		blockedIdsOf(viewer?.id),
	]);
	// Replies by players the viewer blocked are left out (#216), here too.
	if (
		!(doc && (await isShown(doc))) ||
		blocked.some((id) => String(id) === String(doc.authorId))
	) {
		return null;
	}
	const [answer] = await withFolds(
		"forum_comment",
		await hydrate([doc], viewer, thread),
		viewer?.id ?? null
	);
	return answer ?? null;
}

/** Marks reply `commentId` as the answer of the thread, or none (null). */
export async function setAnswer(
	viewer: Viewer,
	param: string,
	commentId: string | null,
	staff?: StaffActor
): Promise<{ answer: ForumComment | null }> {
	const thread = await findThread(param);
	const own = String(thread.authorId) === viewer.id;
	if (!(own || isMod(viewer))) {
		throw new ForumError(
			403,
			"FORBIDDEN",
			"Only the author of this thread can mark the answer."
		);
	}
	assertNotArchived(thread);
	if (!mayAnswer(thread, viewer)) {
		throw new ForumError(
			403,
			"THREAD_LOCKED",
			"This thread is locked. Its answer can no longer be changed."
		);
	}
	const comment = commentId ? await findComment(commentId) : null;
	if (
		comment &&
		!(
			String(comment.threadId) === String(thread._id) &&
			(await isShown(comment))
		)
	) {
		throw commentNotFound();
	}
	const before = thread.answerId ? String(thread.answerId) : null;
	const after = comment ? String(comment._id) : null;
	if (before !== after) {
		await withTransaction(async (session) => {
			const res = await ForumThreadModel.updateOne(
				{ ...NOT_ARCHIVED, _id: thread._id, deleted: FORUM_DELETED.none },
				comment
					? {
							$set: {
								answeredAt: new Date(),
								answeredById: new Types.ObjectId(viewer.id),
								answerId: comment._id,
							},
						}
					: NO_ANSWER,
				{ session }
			);
			if (res.matchedCount !== 1) {
				throw threadNotFound();
			}
			if (!own) {
				await logStaffAction(
					staff ?? { id: viewer.id, name: viewer.id, steamId: viewer.steamId },
					after
						? `marked forum comment ${after} as the answer of thread ${String(thread._id)}`
						: `removed the answer of thread ${String(thread._id)} (forum comment ${before})`,
					{ session }
				);
			}
		});
	}
	return { answer: await answerOf(await findThread(param), viewer) };
}

/** The thread has no answer any more when the reply that was it is gone. */
export async function dropLostAnswer(
	threadId: ObjectId,
	session: ClientSession
): Promise<void> {
	const thread = await ForumThreadModel.findById(threadId)
		.select({ answerId: 1 })
		.session(session)
		.lean<Pick<ThreadDoc, "_id" | "answerId">>();
	if (!thread?.answerId) {
		return;
	}
	const answer = await ForumCommentModel.findById(thread.answerId)
		.select({ parentId: 1 })
		.session(session)
		.lean<Pick<CommentDoc, "_id" | "parentId">>();
	const there =
		answer &&
		(!answer.parentId ||
			(await ForumCommentModel.exists({ _id: answer.parentId }).session(
				session
			)));
	if (!there) {
		await ForumThreadModel.updateOne(
			{ _id: thread._id, answerId: thread.answerId },
			NO_ANSWER,
			{ session }
		);
	}
}

/** A comment was deleted: it, or a reply under it, is no answer any more. */
export async function dropAnswer(
	comment: Pick<CommentDoc, "_id" | "parentId" | "threadId">,
	session: ClientSession
): Promise<void> {
	const thread = await ForumThreadModel.findById(comment.threadId)
		.select({ answerId: 1 })
		.session(session)
		.lean<Pick<ThreadDoc, "_id" | "answerId">>();
	if (!thread?.answerId) {
		return;
	}
	const gone =
		String(thread.answerId) === String(comment._id) ||
		(!comment.parentId &&
			(await ForumCommentModel.exists({
				_id: thread.answerId,
				parentId: comment._id,
			}).session(session)) !== null);
	if (gone) {
		await ForumThreadModel.updateOne(
			{ _id: thread._id, answerId: thread.answerId },
			NO_ANSWER,
			{ session }
		);
	}
}
