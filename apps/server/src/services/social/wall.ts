// A player's guestbook (load_profile_comments, post_profile_comment). Its
// entries are activity posts written on that profile (#1552): rows of
// `social_posts` with a `guestbookOfId`. They show in the Guestbook tab, on
// their own page and among their author's posts, not in the home feeds.

import { plainItemMentions } from "@hype/contracts/item-mentions";
import { DELETED, GuestbookPostModel } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { withFolds } from "../support/reported-comments";
import { assertNotBlocked, blockedIdsOf, notByBlocked } from "./block-checks";
import type { DailyReward } from "./daily";
import { socialForbidden, socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";
import { notify } from "./notify";
import {
	createPost,
	type FeedPost,
	getVisiblePost,
	type NewPostOptions,
	POST_FIELDS,
	type PostLean,
	serializePosts,
} from "./posts";
import { canViewProfile, loadProfileDoc } from "./profiles";
import { type DeleteOptions, deletePost } from "./removal";
import type { Viewer } from "./viewer";

async function openGuestbook(steamId: string, viewer: Viewer | null) {
	const profile = await loadProfileDoc(steamId);
	if (!canViewProfile(profile, viewer)) {
		throw socialForbidden("This profile is private.");
	}
	return profile;
}

/** load_profile_comments.php (cursor-paginated, newest first). */
export async function listWallComments(
	steamId: string,
	viewer: Viewer | null,
	cursor: string | undefined,
	limit: number
) {
	const profile = await openGuestbook(steamId, viewer);
	const docs = await GuestbookPostModel.find(
		{
			deleted: DELETED.visible,
			guestbookOfId: profile.userId,
			...cursorFilter(cursor, "createdAt", -1),
			// Players the viewer blocked are left out (#216).
			...notByBlocked("authorId", await blockedIdsOf(viewer?.id)),
		},
		POST_FIELDS
	)
		.sort("-createdAt -_id")
		.limit(limit + 1)
		.lean<PostLean[]>();
	const page = cursorPage(docs, limit, (d) => ({ id: d._id, v: d.createdAt }));
	return {
		items: await withFolds(
			"profile_comment",
			await serializePosts(page.items, viewer),
			viewer?.id ?? null
		),
		nextCursor: page.nextCursor,
	};
}

/** post_profile_comment.php: a post in a player's guestbook + notify them. */
export async function addWallComment(
	viewer: Viewer & { steamId: string },
	steamId: string,
	rawContent: string,
	options: NewPostOptions = {}
): Promise<{ post: FeedPost; reward: DailyReward | null }> {
	const profile = await openGuestbook(steamId, viewer);
	const own = String(profile.userId) === viewer.id;
	if (!own) {
		await assertNotBlocked(viewer.id, profile.userId);
	}
	const { postId, reward } = await createPost(
		viewer,
		rawContent,
		{
			guestbookOfId: profile.userId,
			only: Boolean(profile.settings?.privateProfile),
		},
		options
	);
	const [post] = await serializePosts(
		[await getVisiblePost(postId, viewer)],
		viewer
	);
	if (!post) {
		throw new Error("Guestbook post serialisation failed");
	}
	if (!own) {
		await notify([
			{
				message: `${viewer.name} posted a comment on your profile: "${plainItemMentions(post.message).slice(0, 200)}"`,
				payload: { commentId: postId, href: `/activity/${postId}`, postId },
				recipientId: profile.userId,
				senderId: viewer.id,
				title: "New Comment",
				type: "social.profile_comment",
			},
		]);
	}
	return { post, reward };
}

/** Delete a guestbook post: its author, the profile's owner, or staff. */
export async function deleteWallComment(
	viewer: Viewer,
	commentId: string,
	options: DeleteOptions = {}
): Promise<number> {
	const found =
		isObjectIdString(commentId) &&
		(await GuestbookPostModel.exists({
			_id: commentId,
			deleted: DELETED.visible,
		}));
	if (!found) {
		throw socialNotFound("Comment not found");
	}
	return deletePost(viewer, commentId, options);
}
