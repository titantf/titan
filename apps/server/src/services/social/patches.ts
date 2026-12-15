// Patch notes (patch.php, rss_patches). Publishing creates a feed post
// (kind "patch") that carries the likes.

import { BlogPostModel, mongoose, PatchModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { excerpt } from "../../lib/sanitize";
import { renderContentMarkdown } from "../core/format";
import {
	LIST_SEARCH_MAX_TIME_MS,
	searchWords,
	underSearchCap,
	wordsFilter,
} from "../core/list-search";
import { announcePublished } from "./announce";
import { type AuthorSummary, loadAuthors } from "./authors";
import {
	createFeedPost,
	isPublished,
	likeState,
	NOT_PUBLISHED,
	type PatchCard,
	PUBLISHED,
	recordView,
	toPatchCard,
	validId,
} from "./content-common";
import { patchLabel, searchCards } from "./content-search";
import { SocialError, socialNotFound } from "./errors";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;

/* --------------------------------- patches -------------------------------- */

const PATCH_CARD_FIELDS = "number title banner publishedAt pinned visible";

/**
 * Patch index: published (everyone) + drafts (editors). `q` keeps patches
 * with every word in the number, title or notes ("2.1.9" finds 2.1.90 on).
 */
export async function listPatches(isEditor: boolean, q?: string) {
	const words = searchWords(q);
	const fields =
		words.length > 0 ? `${PATCH_CARD_FIELDS} content` : PATCH_CARD_FIELDS;
	const find = (live: boolean) =>
		PatchModel.find({
			...(live ? PUBLISHED : NOT_PUBLISHED),
			...wordsFilter(words, ["number", "title", "content"]),
		})
			.sort("-publishedAt -_id")
			.limit(300)
			.select(fields)
			.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
			.lean();
	const [published, drafts] = await underSearchCap(words, () =>
		Promise.all([find(true), isEditor ? find(false) : Promise.resolve([])])
	);
	const cards = (rows: typeof published) =>
		searchCards(rows, words, patchLabel, toPatchCard);
	return { drafts: cards(drafts), published: cards(published) };
}

export interface PatchDetail extends PatchCard {
	author: AuthorSummary | null;
	blog: { banner: string; id: string; title: string; visible: boolean } | null;
	content: string;
	description: string;
	feedPostId: string | null;
	html: string;
	likeCount: number;
	liked: boolean;
	next: { number: string; title: string } | null;
	previous: { number: string; title: string } | null;
	viewCount: number;
}

export async function getPatch(
	number: string,
	viewer: (Viewer & { steamId: string }) | null,
	isEditor: boolean
): Promise<PatchDetail> {
	const patch = await PatchModel.findOne({ number }).lean();
	if (!(patch && (isPublished(patch) || isEditor))) {
		throw socialNotFound("Patch not found");
	}
	const [authors, previous, next, blog, likes] = await Promise.all([
		loadAuthors([patch.authorId]),
		PatchModel.findOne({
			...PUBLISHED,
			publishedAt: { ...PUBLISHED.publishedAt, $lt: patch.publishedAt },
		})
			.sort("-publishedAt")
			.select("number title")
			.lean(),
		PatchModel.findOne({
			...PUBLISHED,
			publishedAt: { $gt: patch.publishedAt ?? PUBLISHED.publishedAt.$gt },
		})
			.sort("publishedAt")
			.select("number title")
			.lean(),
		patch.blogId
			? BlogPostModel.findOne({
					_id: patch.blogId,
					...(isEditor ? {} : PUBLISHED),
				})
					.select("title banner visible")
					.lean()
			: Promise.resolve(null),
		likeState(patch.feedPostId, viewer),
	]);
	return {
		...toPatchCard(patch),
		author: patch.authorId
			? (authors.get(String(patch.authorId)) ?? null)
			: null,
		blog: blog
			? {
					banner: blog.banner ?? "",
					id: String(blog._id),
					title: blog.title ?? "",
					visible: Boolean(blog.visible),
				}
			: null,
		content: patch.content ?? "",
		description: excerpt(patch.content ?? "", 500),
		feedPostId: likes.feedPostId,
		html: renderContentMarkdown(patch.content ?? ""),
		likeCount: likes.likeCount,
		liked: likes.liked,
		next: next ? { number: next.number, title: next.title ?? "" } : null,
		previous: previous
			? { number: previous.number, title: previous.title ?? "" }
			: null,
		viewCount: patch.viewCount ?? 0,
	};
}

export interface PatchInput {
	banner: string;
	/** Linked blog post id (legacy blog_id), empty for none. */
	blogId?: string | null;
	content: string;
	number: string;
	pinned: boolean;
	title: string;
	visible: boolean;
}

async function blogIdOrNull(id?: string | null) {
	if (!id) {
		return null;
	}
	if (!validId(id)) {
		throw new SocialError(400, "BLOG_NOT_FOUND", "Blog post not found");
	}
	const blog = await BlogPostModel.exists({ _id: id });
	if (!blog) {
		throw new SocialError(400, "BLOG_NOT_FOUND", "Blog post not found");
	}
	return blog._id;
}

/** patch.php post_patch (editor-only — legacy had no auth check). */
export async function createPatch(
	viewer: Viewer & { steamId: string },
	input: PatchInput
) {
	const blogId = await blogIdOrNull(input.blogId);
	if (await PatchModel.exists({ number: input.number })) {
		throw new SocialError(
			409,
			"PATCH_EXISTS",
			`Patch ${input.number} already exists`
		);
	}
	const created = await withTransaction(async (session) => {
		const [patch] = await PatchModel.create(
			[
				{
					authorId: new ObjectId(viewer.id),
					authorSteamId: viewer.steamId,
					banner: input.banner,
					blogId: blogId ?? undefined,
					content: input.content,
					number: input.number,
					pinned: input.pinned,
					publishedAt: new Date(),
					title: input.title,
					visible: input.visible,
				},
			],
			{ session }
		);
		if (!patch) {
			throw new Error("Patch not created");
		}
		if (input.visible) {
			const feedPostId = await createFeedPost("patch", patch._id, session);
			await PatchModel.updateOne(
				{ _id: patch._id },
				{ $set: { feedPostId } },
				{ session }
			);
		}
		return { id: patch._id, number: patch.number };
	});
	if (input.visible) {
		await announcePublished("patch", created.id);
	}
	return created.number;
}

/** patch.php update_patch: first publish resets date + feed announcement. */
export async function updatePatch(currentNumber: string, input: PatchInput) {
	const blogId = await blogIdOrNull(input.blogId);
	const updated = await withTransaction(async (session) => {
		const patch = await PatchModel.findOne({ number: currentNumber })
			.session(session)
			.lean();
		if (!patch) {
			throw socialNotFound("Patch not found");
		}
		if (
			input.number !== patch.number &&
			(await PatchModel.exists({ number: input.number }).session(session))
		) {
			throw new SocialError(
				409,
				"PATCH_EXISTS",
				`Patch ${input.number} already exists`
			);
		}
		const set: Record<string, unknown> = {
			banner: input.banner,
			blogId: blogId ?? null,
			content: input.content,
			number: input.number,
			pinned: input.pinned,
			title: input.title,
			updatedAt: new Date(),
			visible: input.visible,
		};
		const publishing = !patch.visible && input.visible;
		if (publishing) {
			set.publishedAt = new Date();
			if (!patch.feedPostId) {
				set.feedPostId = await createFeedPost("patch", patch._id, session);
			}
		}
		await PatchModel.updateOne({ _id: patch._id }, { $set: set }, { session });
		return { id: patch._id, number: input.number, publishing };
	});
	if (updated.publishing) {
		// Draft → visible; no-op when it was announced before.
		await announcePublished("patch", updated.id);
	}
	return updated.number;
}

/** POST /patches/:number/view (see recordBlogView). */
export async function recordPatchView(
	number: string,
	viewer: (Viewer & { steamId: string }) | null
): Promise<number> {
	const patch = await PatchModel.findOne({ number, ...PUBLISHED })
		.select("_id")
		.lean();
	if (!patch) {
		throw socialNotFound("Patch not found");
	}
	await recordView("patch", patch._id, viewer);
	const fresh = await PatchModel.findById(patch._id).select("viewCount").lean();
	return fresh?.viewCount ?? 0;
}
