// Authors editing their activity posts and comments. Each edit keeps the
// replaced version for the edit history (#908, ./revisions).

import { COMMENT_MAX_LENGTH, POST_MAX_LENGTH } from "@hype/contracts/social";
import {
	DELETED,
	mongoose,
	PostModel,
	ReplyModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_PAGE_THREADS,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { cleanText } from "../../lib/sanitize";
import { guildPostAudience } from "../guilds/post-access";
import { assertNotBlocked } from "./block-checks";
import {
	type CommentLean,
	type FeedComment,
	serializeComments,
} from "./comment-serialize";
import { contentText } from "./content-text";
import {
	emptyContent,
	SocialError,
	socialForbidden,
	socialNotFound,
} from "./errors";
import { isObjectIdString } from "./ids";
import { assertItemsShareable } from "./item-share";
import { notifyMentions } from "./notify";
import { assertMayWriteOn, checkPageText } from "./page-threads";
import { findReplyTarget } from "./reply-target";
import { recordRevision } from "./revisions";
import type { Viewer } from "./viewer";
import { getVisiblePost, getVisibleThread } from "./visible-post";

const { ObjectId } = mongoose.Types;

const commentNotFound = () => socialNotFound("Comment not found");

const cleanEdit = (raw: string, max: number) => {
	const content = cleanText(raw, max).replaceAll("\r", "");
	if (!content) {
		throw emptyContent();
	}
	return content;
};

/** New words reach nobody across a block, either way (#216). */
async function assertReaches(
	viewer: Viewer,
	players: readonly (mongoose.Types.ObjectId | null | undefined)[]
): Promise<void> {
	for (const id of players) {
		if (id && String(id) !== viewer.id) {
			// biome-ignore lint/performance/noAwaitInLoops: three at most, the author first
			await assertNotBlocked(viewer.id, id);
		}
	}
}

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
	await assertReaches(viewer, [before.guestbookOfId]);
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

/** The author of the post reads new words first (#788), so an edit waits too. */
const needsApproval = () =>
	new SocialError(
		403,
		"EDIT_NEEDS_APPROVAL",
		"The author of this post approves replies first. Delete yours and write it again"
	);

/** The rules of a new reply that an edit of one keeps as well. */
async function assertMayEditOn(
	post: Awaited<ReturnType<typeof getVisibleThread>>,
	comment: CommentLean,
	viewer: Viewer
): Promise<void> {
	await assertMayWriteOn(post, viewer.id);
	const answers = await findReplyTarget(
		post._id,
		[comment.inReplyToId, comment.replyToId].flatMap((id) => (id ? [id] : []))
	);
	await assertReaches(viewer, [
		post.authorId,
		post.guestbookOfId,
		answers?.authorId,
	]);
	if (post.approveReplies && String(post.authorId) !== viewer.id) {
		throw needsApproval();
	}
}

/** Asked again in the write: the author may have turned approval on since. */
async function assertStillOpen(
	postId: mongoose.Types.ObjectId,
	viewer: Viewer,
	session: mongoose.ClientSession
): Promise<void> {
	const held = await PostModel.findOne(
		{
			_id: postId,
			approveReplies: true,
			authorId: { $ne: new ObjectId(viewer.id) },
		},
		"_id",
		{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK, ...WITH_PAGE_THREADS, session }
	).lean();
	if (held) {
		throw needsApproval();
	}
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
	const post = await getVisibleThread(String(before.postId), viewer, "write");
	if (contentText(before) !== content) {
		await assertMayEditOn(post, before, viewer);
		checkPageText(post, content);
		await assertItemsShareable(viewer.id, content, contentText(before));
		await withTransaction(async (session) => {
			await assertStillOpen(post._id, viewer, session);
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
			onPage: Boolean(post.pageType),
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
