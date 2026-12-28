// What the social pages post in Discord: a blog post when it is first
// published (legacy blog.php), and new activity posts and replies (legacy
// add_post.php / post_comment.php). A blog post is announced once: the first
// publish claims `announcedAt`, saved together with the Discord post, so later
// edits never repost; a post given up at once (Discord calls it invalid) releases
// the claim so the next publish tries again.
import { BlogPostModel, type mongoose } from "@hype/db";

import { ENV } from "../../env.server";
import { type Card, cardMessage } from "../discord-feeds/card";
import {
	type PostDeps,
	postInBackground,
	postToFeed,
	targetOf,
} from "../discord-feeds/post";
import { discordText } from "../discord-feeds/text";
import { previewText } from "../events/queries";

/** The card, with a ping of the configured role (only that role may ping). */
export function announcementBody(card: Card, roleId?: string | null) {
	const message = cardMessage(card);
	return roleId
		? {
				...message,
				allowed_mentions: { parse: [], roles: [roleId] },
				content: `<@&${roleId}>`,
			}
		: message;
}

/**
 * Announce blog post `id` when it is visible and not yet announced. Call after the
 * publishing transaction committed. True when it is posted, or will be.
 */
export async function announcePublished(
	id: mongoose.Types.ObjectId | string,
	deps: PostDeps = {}
): Promise<boolean> {
	if (!targetOf("announcements", deps)) {
		return false;
	}
	const now = new Date();
	const unannounced = {
		_id: id,
		announcedAt: { $exists: false },
		visible: true,
	};
	const blog = await BlogPostModel.findOne(unannounced)
		.select("banner content title")
		.lean<{
			_id: mongoose.Types.ObjectId;
			banner?: string;
			content?: string;
			title?: string;
		}>();
	if (!blog) {
		return false;
	}
	const result = await postToFeed(
		"announcements",
		// The claim is what makes it once; the time lets a refused post go again.
		`blog:${String(blog._id)}:${now.getTime()}`,
		announcementBody(
			{
				author: "New blog post",
				description: discordText(previewText(blog.content ?? ""), 600),
				image: blog.banner,
				title: discordText(blog.title || "titan.tf", 256),
				url: `/blog/${String(blog._id)}`,
			},
			ENV.DISCORD_ANNOUNCEMENTS_ROLE_ID
		),
		{
			claim: async (session) => {
				const { modifiedCount } = await BlogPostModel.updateOne(
					unannounced,
					{ $set: { announcedAt: now } },
					{ session }
				);
				return modifiedCount > 0;
			},
		},
		deps
	);
	if (result === "failed") {
		await BlogPostModel.updateOne(
			{ _id: blog._id, announcedAt: now },
			{ $unset: { announcedAt: 1 } }
		);
	}
	return result === "sent" || result === "queued";
}

/**
 * A new activity post in the community channel. The link only: what the
 * player wrote, name included, never shows under the site's name.
 */
export function announcePost(postId: string): void {
	postInBackground(
		"activity",
		`post:${postId}`,
		cardMessage({ title: "New post", url: `/activity/${postId}` })
	);
}

/** A reply to an activity post: one escaped line, no live links. */
export function announceReply(reply: {
	authorName: string;
	commentId: mongoose.Types.ObjectId | string;
	content: string;
	postId: string;
}): void {
	postInBackground(
		"activity",
		`comment:${String(reply.commentId)}`,
		cardMessage({
			description: discordText(reply.content, 1700),
			title: `${discordText(reply.authorName, 64)} replied`,
			url: `/activity/${reply.postId}`,
		})
	);
}
