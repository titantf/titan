// Replies that wait for the post author's approval (#788, "Review and
// approve replies"). A held reply lives in its own collection until the
// author approves it (it becomes a normal comment, at the time it was
// written) or it is declined or withdrawn (it is deleted). Only the post's
// author and the reply's writer ever see it.
import { type mongoose, PendingReplyModel, UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { blockersAmong } from "./block-checks";
import {
	type FeedComment,
	type HeldReply,
	serializeComments,
} from "./comment-serialize";
import { publishComment } from "./comments";
import { socialForbidden, socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";
import { notify, snippet } from "./notify";
import { dropNotices } from "./post-notices";
import { getVisiblePost } from "./posts";
import { findReplyTarget } from "./reply-target";
import type { Viewer } from "./viewer";

type ObjectIdT = mongoose.Types.ObjectId;

const alreadyHandled = () => socialNotFound("This reply was already handled");

const findHeld = async (heldId: string): Promise<HeldReply> => {
	const held = isObjectIdString(heldId)
		? await PendingReplyModel.findById(heldId).lean<HeldReply>()
		: null;
	if (!held) {
		throw alreadyHandled();
	}
	return held;
};

/** It waits no more: its row goes, and "Reply to approve" with it. */
async function takeHeld(
	held: HeldReply,
	session: mongoose.ClientSession
): Promise<boolean> {
	const { deletedCount } = await PendingReplyModel.deleteOne(
		{ _id: held._id },
		{ session }
	);
	await dropNotices({ commentId: held._id, postId: held.postId }, session);
	return deletedCount > 0;
}

/** The post's author lets a held reply in: it shows as a normal comment. */
export async function approveReply(
	viewer: Viewer,
	heldId: string
): Promise<FeedComment> {
	const held = await findHeld(heldId);
	const post = await getVisiblePost(String(held.postId), viewer);
	if (String(post.authorId) !== viewer.id) {
		throw socialForbidden("Only the author of the post can approve replies");
	}
	const writer = await UserModel.findById(held.authorId, "name").lean<{
		_id: ObjectIdT;
		name?: string;
	}>();
	// What it answered may be gone meanwhile: then it goes under the top-level
	// comment, and without that one it stands alone.
	const target = await findReplyTarget(
		post._id,
		[held.inReplyToId, held.replyToId].flatMap((id) => (id ? [id] : []))
	);
	const { comment } = await publishComment(
		{
			id: String(held.authorId),
			name: writer?.name ?? "A player",
			role: null,
			steamId: held.authorSteamId ?? "",
		},
		post,
		held.message,
		{
			approvedBy: viewer.id,
			// One approval wins: a second press finds the row gone. It goes with
			// the comment's write, so a write that fails leaves it waiting (#4314).
			claim: async (session) => {
				if (!(await takeHeld(held, session))) {
					throw alreadyHandled();
				}
			},
			createdAt: held.createdAt,
			target,
		}
	);
	// A writer who blocked the author meanwhile hears nothing of them (#6667).
	const blockers = await blockersAmong(viewer.id, [held.authorId]);
	if (!blockers.has(String(held.authorId))) {
		await notify([
			{
				message: `${viewer.name} approved your reply: "${snippet(held.message)}"`,
				payload: {
					// Deleting the comment takes this along (./post-notices).
					commentId: String(comment._id),
					href: `/activity/${String(post._id)}#comment-${String(comment._id)}`,
					postId: String(post._id),
				},
				recipientId: held.authorId,
				senderId: post.authorId ?? undefined,
				title: "Reply approved",
				type: "social.comment",
			},
		]);
	}
	const [serialized] = await serializeComments([comment], viewer);
	if (!serialized) {
		throw new Error("Comment serialisation failed");
	}
	return serialized;
}

/** The post's author declines a held reply, or its writer takes it back. */
export async function dropReply(viewer: Viewer, heldId: string): Promise<void> {
	const held = await findHeld(heldId);
	const post = await getVisiblePost(String(held.postId), viewer);
	const mayDrop =
		String(post.authorId) === viewer.id || String(held.authorId) === viewer.id;
	if (!mayDrop) {
		throw alreadyHandled();
	}
	await withTransaction((session) => takeHeld(held, session));
}
