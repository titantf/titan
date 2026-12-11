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

const URL_RE = /https?:\/\/\S+/gu;
const WORD_RE = /[A-Za-z'-]+/gu;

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

/** Create the feed announcement (kind blog/patch) for a newly published item. */
export async function createFeedPost(
	kind: "blog" | "patch",
	refId: ObjectIdT,
	session: mongoose.ClientSession
) {
	// Legacy announcements had steamid '0' (system post): no author.
	const [post] = await PostModel.create(
		[
			{
				kind,
				payload:
					kind === "blog"
						? { blogId: String(refId) }
						: { patchId: String(refId) },
				refId: String(refId),
				refType: kind === "blog" ? "BlogPost" : "Patch",
			},
		],
		{ session }
	);
	return post?._id;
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
	publishedAt: (b.publishedAt ?? new Date(0)).toISOString(),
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
	publishedAt: (p.publishedAt ?? new Date(0)).toISOString(),
	title: p.title ?? "",
	visible: Boolean(p.visible),
});
