// Shared helpers for blog posts and patch notes: reading time, unique views,
// like state of the feed announcement and the announcement itself.
import {
	BlogPostModel,
	BlogViewModel,
	DELETED,
	mongoose,
	PatchModel,
	PatchViewModel,
	PostLikeModel,
	PostModel,
} from "@hype/db";

import { renderMarkdown, toPlainText } from "../../lib/sanitize";
import { isDuplicateKey } from "./errors";
import { isObjectIdString } from "./ids";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

const URL_RE = /https?:\/\/\S+/g;

/** A date at or before the start of Unix time is an unset field, not a day. */
const EPOCH = new Date(0);

/**
 * Live for everyone: shown, with a real publish date. A draft, or a post
 * whose date was never set, stays off every public list, feed and page.
 */
export const PUBLISHED = { publishedAt: { $gt: EPOCH }, visible: true };

/** The editors' drafts list: everything that is not live (see PUBLISHED). */
export const NOT_PUBLISHED = { $nor: [PUBLISHED] };

/** Whether a loaded post is live for everyone (see PUBLISHED). */
export const isPublished = (p: {
	publishedAt?: Date | null;
	visible?: boolean;
}): boolean => Boolean(p.visible) && (p.publishedAt?.getTime() ?? 0) > 0;

/** ISO date, or "" when the date was never set (never "1 Jan 1970"). */
const isoOrEmpty = (date?: Date | null): string =>
	date && date.getTime() > 0 ? date.toISOString() : "";
const WORD_RE = /[A-Za-z'-]+/g;

/** Legacy estimate_reading_time(): 200 wpm; "<m>m" or "<s> sec" under a minute. */
export function estimateReadingTime(markdown: string): string {
	const text = toPlainText(renderMarkdown(markdown.replaceAll("#", "")))
		.replace(URL_RE, "")
		.trim();
	const words = text.match(WORD_RE)?.length ?? 0;
	const minutes = Math.floor(words / 200);
	if (minutes === 0) {
		return `${Math.floor((words % 200) / (200 / 60))} sec`;
	}
	return `${minutes}m`;
}

export const validId = isObjectIdString;

/** Record a unique view (blog_view / patch_view) and bump the counter once. */
export async function recordView(
	kind: "blog" | "patch",
	targetId: ObjectIdT,
	viewer: (Viewer & { steamId: string }) | null
) {
	if (!viewer) {
		return;
	}
	const userId = new ObjectId(viewer.id);
	try {
		if (kind === "blog") {
			const res = await BlogViewModel.updateOne(
				{ blogId: targetId, userId },
				{ $setOnInsert: { createdAt: new Date(), steamId: viewer.steamId } },
				{ upsert: true }
			);
			if (res.upsertedCount === 1) {
				await BlogPostModel.updateOne(
					{ _id: targetId },
					{ $inc: { viewCount: 1 } }
				);
			}
		} else {
			const res = await PatchViewModel.updateOne(
				{ patchId: targetId, userId },
				{ $setOnInsert: { createdAt: new Date(), steamId: viewer.steamId } },
				{ upsert: true }
			);
			if (res.upsertedCount === 1) {
				await PatchModel.updateOne(
					{ _id: targetId },
					{ $inc: { viewCount: 1 } }
				);
			}
		}
	} catch (error) {
		// Concurrent first view of the same user: the other request counted it.
		if (!isDuplicateKey(error)) {
			throw error;
		}
	}
}

export async function likeState(
	feedPostId: ObjectIdT | null | undefined,
	viewer: Viewer | null
) {
	if (!feedPostId) {
		return { feedPostId: null, likeCount: 0, liked: false };
	}
	const [post, liked] = await Promise.all([
		PostModel.findOne({ _id: feedPostId, deleted: DELETED.visible })
			.select("likeCount")
			.lean(),
		viewer
			? PostLikeModel.exists({
					postId: feedPostId,
					userId: new ObjectId(viewer.id),
				})
			: Promise.resolve(null),
	]);
	if (!post) {
		return { feedPostId: null, likeCount: 0, liked: false };
	}
	return {
		feedPostId: String(feedPostId),
		likeCount: post.likeCount ?? 0,
		liked: Boolean(liked),
	};
}

/** Create the feed announcement of a newly published blog post. */
export async function createFeedPost(
	refId: ObjectIdT,
	session: mongoose.ClientSession
) {
	// Legacy announcements had steamid '0' (system post): no author.
	const [post] = await PostModel.create(
		[
			{
				kind: "blog",
				payload: { blogId: String(refId) },
				refId: String(refId),
				refType: "BlogPost",
			},
		],
		{ session }
	);
	return post?._id;
}

/** Marks a feed post as hidden by `showFeedPosts`, not removed by a person. */
const HIDDEN = {
	deleted: DELETED.author,
	deletedReason: "The blog post is not published",
};

/**
 * The feed posts of a blog post leave the feed while it is not published, and
 * come back with it (#4503). Nothing is deleted, and one that staff removed
 * stays removed. An imported blog post can have a second one, by its old id.
 */
export async function showFeedPosts(
	blog: { _id: ObjectIdT; feedPostId?: ObjectIdT | null; legacyId?: unknown },
	shown: boolean,
	session: mongoose.ClientSession
): Promise<void> {
	const refs: Record<string, unknown>[] = [{ refId: String(blog._id) }];
	if (blog.feedPostId) {
		refs.push({ _id: blog.feedPostId });
	}
	if (blog.legacyId) {
		refs.push({ "payload.legacyBlogId": blog.legacyId });
	}
	if (shown) {
		await PostModel.updateMany(
			{ $or: refs, kind: "blog", ...HIDDEN },
			{
				$set: { deleted: DELETED.visible },
				$unset: { deletedAt: 1, deletedReason: 1 },
			},
			{ session }
		);
		return;
	}
	await PostModel.updateMany(
		{ $or: refs, deleted: DELETED.visible, kind: "blog" },
		{ $set: { ...HIDDEN, deletedAt: new Date() } },
		{ session }
	);
}

export interface BlogCard {
	banner: string;
	id: string;
	pinned: boolean;
	publishedAt: string;
	/** Searches only: the text around the match when the title does not show it. */
	snippet?: string;
	title: string;
	visible: boolean;
}

export const toBlogCard = (b: {
	_id: ObjectIdT;
	banner?: string;
	pinned?: boolean;
	publishedAt?: Date;
	title?: string;
	visible?: boolean;
}): BlogCard => ({
	banner: b.banner ?? "",
	id: String(b._id),
	pinned: Boolean(b.pinned),
	publishedAt: isoOrEmpty(b.publishedAt),
	title: b.title ?? "",
	visible: Boolean(b.visible),
});

export interface PatchCard {
	banner: string;
	id: string;
	number: string;
	pinned: boolean;
	publishedAt: string;
	/** Searches only: the text around the match when the title does not show it. */
	snippet?: string;
	title: string;
	visible: boolean;
}

export const toPatchCard = (p: {
	_id: ObjectIdT;
	banner?: string;
	number: string;
	pinned?: boolean;
	publishedAt?: Date;
	title?: string;
	visible?: boolean;
}): PatchCard => ({
	banner: p.banner ?? "",
	id: String(p._id),
	number: p.number,
	pinned: Boolean(p.pinned),
	publishedAt: isoOrEmpty(p.publishedAt),
	title: p.title ?? "",
	visible: Boolean(p.visible),
});
