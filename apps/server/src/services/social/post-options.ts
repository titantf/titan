// What the author of a post changes from its menu (#788). Moved out of ./posts.
import type { PostOptionsBody } from "@hype/contracts/social";
import { PostModel } from "@hype/db";

import { guildPostAccess } from "../guilds/post-access";
import { SocialError, socialForbidden } from "./errors";
import { assertCanPick } from "./reply-rules";
import type { Viewer } from "./viewer";
import { getVisiblePost } from "./visible-post";

/**
 * The author changes a post's options from its menu (#788): who may reply
 * and quote, whether replies wait for approval, whether people may react
 * (#6345), and, for a post on a guild page, whether only the guild's members
 * read it. A setting back at its
 * default is left out of the row, as on a new post.
 */
export async function setPostOptions(
	viewer: Viewer,
	postId: string,
	options: PostOptionsBody
): Promise<void> {
	const post = await getVisiblePost(postId, viewer, "write");
	if (post.kind !== "user" || String(post.authorId) !== viewer.id) {
		throw socialForbidden("Only the author can change this post's options");
	}
	if (options.guildOnly !== undefined) {
		const member =
			post.guildId &&
			(await guildPostAccess(
				{ guildId: post.guildId, guildOnly: true },
				viewer
			)) === "write";
		if (!member) {
			throw new SocialError(
				400,
				"NOT_GUILD_POST",
				"Only a member's post on a guild page can be kept to the guild"
			);
		}
	}
	await assertCanPick(viewer.id, options.replyAudience, post.replyAudience);
	const set: Record<string, unknown> = { updatedAt: new Date() };
	const unset: Record<string, ""> = {};
	const put = (key: string, value: unknown) => {
		if (value) {
			set[key] = value;
		} else {
			unset[key] = "";
		}
	};
	if (options.replyAudience !== undefined) {
		put(
			"replyAudience",
			options.replyAudience === "anyone" ? null : options.replyAudience
		);
	}
	if (options.allowReactions !== undefined) {
		put("allowReactions", options.allowReactions);
	}
	if (options.approveReplies !== undefined) {
		put("approveReplies", options.approveReplies);
	}
	if (options.guildOnly !== undefined) {
		put("guildOnly", options.guildOnly);
	}
	await PostModel.updateOne(
		{ _id: post._id },
		Object.keys(unset).length > 0 ? { $set: set, $unset: unset } : { $set: set }
	);
}
