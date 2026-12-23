// Authors editing their activity posts and comments. Each edit keeps the
// replaced version for the edit history (#908, ./revisions).

import { COMMENT_MAX_LENGTH, POST_MAX_LENGTH } from "@hype/contracts/social";
import { DELETED, mongoose, PostModel, ReplyModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { cleanText } from "../../lib/sanitize";
import { guildPostAudience } from "../guilds/post-access";
import {
	type CommentLean,
	type FeedComment,
	serializeComments,
} from "./comment-serialize";
import { contentText } from "./content-text";
import { emptyContent, socialForbidden, socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";
import { assertItemsShareable } from "./item-share";
import { notifyMentions } from "./notify";
import { getVisiblePost } from "./posts";
import { recordRevision } from "./revisions";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;

const commentNotFound = () => socialNotFound("Comment not found");

const cleanEdit = (raw: string, max: number) => {
	const content = cleanText(raw, max).replaceAll("\r", "");
	if (!content) {
		throw emptyContent();
	}
	return content;
};

/**
 * posts.php submit_edits: owner edits a user post. `linkCard` shows or hides
 * its link preview (#1574); that alone is no edit of the words, so it leaves
 * no version behind and no "edited" mark.
 */
export async function editPost(
	viewer: Viewer,
	postId: string,
	rawContent: string,
	{ linkCard }: { linkCard?: boolean } = {}
): Promise<void> {
	const content = cleanEdit(rawContent, POST_MAX_LENGTH);
	if (!isObjectIdString(postId)) {
		throw socialNotFound("Post not found");
	}
	// An author who left the guild can no longer write in its posts.
	const before = await getVisiblePost(postId, viewer, "write");
	if (
		String(before.authorId) !== viewer.id ||
		before.kind !== "user" ||
		before.repostOfId
	) {
		throw socialNotFound("Post not found");
	}
	const card =
		linkCard === undefined || linkCard !== Boolean(before.linkCardOff)
			? {}
			: { linkCardOff: !linkCard };
	const own = {
		_id: postId,
		authorId: new ObjectId(viewer.id),
		deleted: DELETED.visible,
		kind: "user" as const,
	};
	if (contentText(before) === content) {
		if (Object.keys(card).length > 0) {
			await PostModel.updateOne(own, {
				$set: { ...card, updatedAt: new Date() },
			});
		}
		return;
	}
	await assertItemsShareable(viewer.id, content, contentText(before));
	await withTransaction(async (session) => {
		const { quick } = await recordRevision({
			authorId: viewer.id,
			createdAt: before.createdAt,
			editorId: viewer.id,
			message: contentText(before),
			session,
			targetId: before._id,
			targetType: "post",
		});
		const res = await PostModel.updateOne(
			own,
			{
				$set: {
					...card,
					...(quick ? {} : { editedAt: new Date() }),
					// the edited text is clean even when the post came from the legacy site
					legacyTextFixedAt: new Date(),
					message: content,
					updatedAt: new Date(),
				},
			},
			{ session }
		);
		if (res.matchedCount === 0) {
			throw socialNotFound("Post not found");
		}
	});
	// Players the edit adds hear about it; the ones told before do not again.
	await notifyMentions({
		audience: await guildPostAudience(before),
		authorId: viewer.id,
		authorName: viewer.name,
		context: "post",
		postId,
		previous: before.message ?? "",
		text: content,
	});
}

/** The author edits their own comment or reply on a post they may answer. */
export async function editComment(
	viewer: Viewer,
	commentId: string,
	rawContent: string
): Promise<FeedComment> {
	const content = cleanEdit(rawContent, COMMENT_MAX_LENGTH);
	if (!isObjectIdString(commentId)) {
		throw commentNotFound();
	}
	const before = await ReplyModel.findOne({
		_id: commentId,
		deleted: DELETED.visible,
	}).lean<CommentLean>();
	if (!before) {
		throw commentNotFound();
	}
	if (String(before.authorId) !== viewer.id) {
		throw socialForbidden("You can only edit your own comments");
	}
	const post = await getVisiblePost(String(before.postId), viewer, "write");
	if (contentText(before) !== content) {
		await assertItemsShareable(viewer.id, content, contentText(before));
		await withTransaction(async (session) => {
			const { quick } = await recordRevision({
				authorId: before.authorId,
				createdAt: before.createdAt,
				editorId: viewer.id,
				message: contentText(before),
				session,
				targetId: before._id,
				targetType: "comment",
			});
			const res = await ReplyModel.updateOne(
				{ _id: before._id, deleted: DELETED.visible },
				{
					$set: {
						...(quick ? {} : { editedAt: new Date() }),
						legacyTextFixedAt: new Date(),
						message: content,
						updatedAt: new Date(),
					},
				},
				{ session }
			);
			if (res.matchedCount === 0) {
				throw commentNotFound();
			}
		});
		await notifyMentions({
			audience: await guildPostAudience(post),
			authorId: viewer.id,
			authorName: viewer.name,
			commentId: before._id,
			context: before.replyToId ? "reply" : "comment",
			postId: post._id,
			previous: before.message ?? "",
			text: content,
		});
	}
	const after = await ReplyModel.findById(before._id).lean<CommentLean>();
	const [comment] = after ? await serializeComments([after], viewer) : [];
	if (!comment) {
		throw commentNotFound();
	}
	return comment;
}
