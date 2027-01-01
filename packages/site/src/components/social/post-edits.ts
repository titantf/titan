import type { PostOptionsResponse } from "@hype/contracts/social";
import {
	type InfiniteData,
	type QueryClient,
	useQueryClient,
} from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { REPLY_COUNTS_KEY } from "@/lib/live/query-keys";
import { countKeysOf } from "./known-counts";
import { isPostPage } from "./post-href";
import type { FeedPage, FeedPost } from "./types";

/**
 * What an edit, a vote (#354), a highlight (#345) or an award (#172) changes
 * of a post; its likes and the rest stay as they are.
 */
const editedPart = (post: FeedPost) => ({
	allowReactions: post.allowReactions,
	approveReplies: post.approveReplies,
	attachments: post.attachments,
	awards: post.awards,
	canHighlight: post.canHighlight,
	canReply: post.canReply,
	editedAt: post.editedAt,
	event: post.event,
	guild: post.guild,
	highlightedUntil: post.highlightedUntil,
	html: post.html,
	linkCard: post.linkCard,
	message: post.message,
	poll: post.poll,
	replyAudience: post.replyAudience,
});

/** Changes when the server sends another version of the post. */
const versionOf = (post: FeedPost) => JSON.stringify(editedPart(post));

/**
 * The post as its card shows it: an edit made here counts at once (#1574),
 * until the server sends the post in another version.
 */
export function useShownEdit(sentPost: FeedPost) {
	const sent = versionOf(sentPost);
	const [shown, setShown] = useState<{ post: FeedPost | null; sent: string }>({
		post: null,
		sent,
	});
	if (shown.sent !== sent) {
		setShown({ post: null, sent });
	}
	return {
		onEdited: (post: FeedPost) => setShown({ post, sent }),
		post:
			shown.post && shown.sent === sent
				? { ...sentPost, ...editedPart(shown.post) }
				: sentPost,
	};
}

/** A loaded feed with one post changed, wherever it is listed. */
export function withChangedPost(
	data: InfiniteData<FeedPage> | undefined,
	id: string,
	change: (post: FeedPost) => FeedPost
): InfiniteData<FeedPage> | undefined {
	if (!data?.pages) {
		return data;
	}
	const swap = (items: FeedPost[]) =>
		items.map((item) => (item.id === id ? change(item) : item));
	return {
		...data,
		pages: data.pages.map((page) => ({
			...page,
			items: swap(page.items),
			...(page.pinned ? { pinned: swap(page.pinned) } : {}),
		})),
	};
}

/** A loaded feed with `post` in its new version, wherever it is listed. */
export const withEditedPost = (
	data: InfiniteData<FeedPage> | undefined,
	post: FeedPost
): InfiniteData<FeedPage> | undefined =>
	withChangedPost(data, post.id, (item) => ({ ...item, ...editedPart(post) }));

/** A loaded feed after the viewer turned a post's notifications on or off. */
export const withSubscription = (
	data: InfiniteData<FeedPage> | undefined,
	id: string,
	subscribed: boolean
): InfiniteData<FeedPage> | undefined =>
	withChangedPost(data, id, (post) => ({ ...post, subscribed }));

/** The post after its reply settings, or who reads it, were saved. */
export const withPostOptions = (
	post: FeedPost,
	options: PostOptionsResponse["options"]
): FeedPost => ({
	...post,
	allowReactions: options.allowReactions,
	approveReplies: options.approveReplies,
	guild:
		post.guild && options.guildOnly !== null
			? { ...post.guild, only: options.guildOnly }
			: post.guild,
	replyAudience: options.replyAudience,
});

/**
 * After new options: reads again what the comments of the post take from
 * them, its reply rules (comments.tsx `commentsKey`) and the reactions (#6345).
 */
export function readOptionsAgain(client: QueryClient, postId: string) {
	for (const queryKey of [
		["social", "comments", postId],
		REPLY_COUNTS_KEY,
		...countKeysOf([postId]),
	]) {
		client.invalidateQueries({ queryKey });
	}
}

/**
 * What an edit says about the link card: nothing unless the author changed
 * it. `wasOff`: the post went without its link's card before.
 */
export function linkCardEdit({
	off,
	url,
	wasOff,
}: {
	off: boolean;
	/** The link the card is for, null without one. */
	url: string | null;
	wasOff: boolean;
}): { linkCard?: boolean } {
	return url === null || off === wasOff ? {} : { linkCard: !off };
}

/**
 * After a repost or a subscription: has a post's own page read again. The
 * server drew it, and Back would bring it as it was before. The feeds hold
 * their posts themselves, so there it does nothing.
 */
export function useRefreshPostPage() {
	const path = usePathname();
	const router = useRouter();
	return () => {
		if (isPostPage(path)) {
			router.refresh();
		}
	};
}

/**
 * Puts an edited post into every loaded feed, and has the lists and pages
 * that hold it another way read again.
 */
export function useApplyEdit() {
	const queryClient = useQueryClient();
	const router = useRouter();
	return (post: FeedPost) => {
		queryClient.setQueriesData<InfiniteData<FeedPage>>(
			{ queryKey: ["social", "feed"] },
			(data) => withEditedPost(data, post)
		);
		const stale: string[][] = [
			["social", "comments", post.id],
			["social", "edit-history", "post", post.id],
		];
		if (post.guild) {
			stale.push(["guilds", post.guild.tag, "posts"]);
		}
		for (const queryKey of stale) {
			queryClient.invalidateQueries({ queryKey });
		}
		// The pages the server drew: the post's own, and the dialog over a feed.
		router.refresh();
	};
}
