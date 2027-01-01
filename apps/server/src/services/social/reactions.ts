// Reactions on activity posts and their comments (#6345), next to the heart:
// the forum's rules (../forum/reactions), where the post's author switched
// them on. A comment follows the post it is under. They pay no gems.
import { isEmojiReaction } from "@hype/contracts/emoji";
import type { SocialReactionResponse } from "@hype/contracts/reactions";
import {
	mongoose,
	PostModel,
	PostReactionModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_REPLIES,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	assertFits,
	type ReactionKey,
	reactionKeyBesideLike,
} from "../forum/reaction-key";
import { guildPostAudience, inAudience } from "../guilds/post-access";
import { assertNotBlocked } from "./block-checks";
import { findComment } from "./comments";
import { contentPlainSource } from "./content-text";
import { SocialError, socialNotFound } from "./errors";
import { commentHref, notify, snippet } from "./notify";
import { recentlyNotified, retryOnDuplicate } from "./post-reactions";
import { reactionsOn } from "./reactions-read";
import type { Viewer } from "./viewer";
import { getVisiblePost } from "./visible-post";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;
type Reactor = Viewer & { steamId: string };

/** Writes or removes the row and keeps the count; false: it was so already. */
function setRow(
	postId: ObjectIdT,
	userId: ObjectIdT,
	{ emoji, emoteId }: ReactionKey,
	reacted: boolean
): Promise<boolean> {
	const key = { emoteId, postId, userId };
	return retryOnDuplicate(() =>
		withTransaction(async (session) => {
			if (reacted) {
				if (await PostReactionModel.exists(key).session(session)) {
					return false;
				}
				assertFits(
					{
						kinds: await PostReactionModel.distinct("emoteId", {
							postId,
						}).session(session),
						own: await PostReactionModel.countDocuments({
							postId,
							userId,
						}).session(session),
					},
					emoteId
				);
				await PostReactionModel.create([{ ...key, emoji }], { session });
			} else {
				const removed = await PostReactionModel.deleteOne(key, { session });
				if (removed.deletedCount === 0) {
					return false;
				}
			}
			await PostModel.updateOne(
				{ _id: postId },
				{ $inc: { reactionCount: reacted ? 1 : -1 } },
				{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK, ...WITH_REPLIES, session }
			);
			return true;
		})
	);
}

interface Target {
	authorId: ObjectIdT;
	href: string;
	id: ObjectIdT;
	/** What its author is told they reacted to. */
	named: string;
	postId: string;
}

/** An emote that was deleted since can still be taken back, not added. */
const keyOf = async (
	reactionId: string,
	reacted: boolean
): Promise<ReactionKey> =>
	reacted || isEmojiReaction(reactionId)
		? await reactionKeyBesideLike(reactionId)
		: { emoteId: new ObjectId(reactionId) };

/** The post as the reactor sees it, with its author's switch on. */
async function openPost(viewer: Reactor, postId: string) {
	const post = await getVisiblePost(postId, viewer, "write");
	if (!(post.allowReactions && post.kind === "user" && post.authorId)) {
		throw new SocialError(403, "REACTIONS_OFF", "Reactions are off here.");
	}
	return { ...post, authorId: post.authorId };
}

async function react(
	viewer: Reactor,
	{ authorId, href, id, named, postId }: Target,
	mayRead: (userId: ObjectIdT) => Promise<boolean>,
	reactionId: string,
	reacted: boolean
): Promise<SocialReactionResponse> {
	const key = await keyOf(reactionId, reacted);
	const userId = new ObjectId(viewer.id);
	const own = String(authorId) === viewer.id;
	if (reacted && !own) {
		await assertNotBlocked(userId, authorId);
	}
	const changed = await setRow(id, userId, key, reacted);
	const targetId = String(id);
	if (
		changed &&
		reacted &&
		!own &&
		(await mayRead(authorId)) &&
		!(await recentlyNotified(authorId, userId, "social.reaction", targetId))
	) {
		await notify([
			{
				message: `${viewer.name} reacted to ${named}`,
				payload: { href, postId, targetId },
				recipientId: authorId,
				senderId: userId,
				title: "New Reaction",
				type: "social.reaction",
			},
		]);
	}
	const groups = await reactionsOn([{ _id: id, reactionCount: 1 }], viewer.id);
	return { reacted, reactions: groups.get(targetId) ?? [] };
}

/** Sets the viewer's reaction on a post. */
export async function setPostReaction(
	viewer: Reactor,
	postId: string,
	reactionId: string,
	reacted: boolean
): Promise<SocialReactionResponse> {
	const post = await openPost(viewer, postId);
	const text = snippet(contentPlainSource(post));
	return react(
		viewer,
		{
			authorId: post.authorId,
			href: `/activity/${postId}`,
			id: post._id,
			named: text ? `your post: "${text}"` : "your post",
			postId,
		},
		async (userId) => inAudience(await guildPostAudience(post), userId),
		reactionId,
		reacted
	);
}

/** Sets the viewer's reaction on a comment or reply under a post. */
export async function setCommentReaction(
	viewer: Reactor,
	commentId: string,
	reactionId: string,
	reacted: boolean
): Promise<SocialReactionResponse> {
	const comment = await findComment(commentId);
	if (!comment) {
		throw socialNotFound("Comment not found");
	}
	const postId = String(comment.postId);
	const post = await openPost(viewer, postId);
	return react(
		viewer,
		{
			authorId: comment.authorId,
			href: commentHref({ onPage: false, postId: comment.postId }, commentId),
			id: comment._id,
			named: `your comment: "${snippet(contentPlainSource(comment))}"`,
			postId,
		},
		async (userId) => inAudience(await guildPostAudience(post), userId),
		reactionId,
		reacted
	);
}
