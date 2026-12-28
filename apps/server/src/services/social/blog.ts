// Blog posts (blog.php, rss_blogs) and the home news highlights. Publishing
// creates a feed post (kind "blog") that carries the likes (legacy reused
// post_likes the same way).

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
import { listUpdates } from "../updates/queries";
import { announcePublished } from "./announce";
import { type AuthorSummary, loadAuthors } from "./authors";
import {
	type BlogCard,
	createFeedPost,
	estimateReadingTime,
	isPublished,
	likeState,
	NOT_PUBLISHED,
	PUBLISHED,
	recordView,
	showFeedPosts,
	toBlogCard,
	validId,
} from "./content-common";
import { searchCards } from "./content-search";
import { SocialError, socialNotFound } from "./errors";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;

const DIGITS_RE = /^\d{1,9}$/;

/* ---------------------------------- blog ---------------------------------- */

const BLOG_CARD_FIELDS = "title banner publishedAt pinned visible";

/**
 * Blog index: published (everyone) + drafts (editors). Fixes legacy "public
 * list empty" bug. `q` keeps posts with every word in the title or text.
 */
export async function listBlogs(isEditor: boolean, q?: string) {
	const words = searchWords(q);
	const fields =
		words.length > 0 ? `${BLOG_CARD_FIELDS} content` : BLOG_CARD_FIELDS;
	const find = (live: boolean) =>
		BlogPostModel.find({
			...(live ? PUBLISHED : NOT_PUBLISHED),
			...wordsFilter(words, ["title", "content"]),
		})
			.sort("-publishedAt -_id")
			.limit(200)
			.select(fields)
			.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
			.lean();
	const [published, drafts] = await underSearchCap(words, () =>
		Promise.all([find(true), isEditor ? find(false) : Promise.resolve([])])
	);
	const cards = (rows: typeof published) =>
		searchCards(rows, words, (b) => b.title ?? "", toBlogCard);
	return { drafts: cards(drafts), published: cards(published) };
}

export interface BlogDetail extends BlogCard {
	author: AuthorSummary | null;
	content: string;
	description: string;
	feedPostId: string | null;
	html: string;
	likeCount: number;
	liked: boolean;
	patch: { banner: string; number: string; visible: boolean } | null;
	previous: { id: string; title: string } | null;
	readingTime: string;
	viewCount: number;
}

/** ObjectId, or the numeric legacy id used by old links (blog/<id>). */
function blogFilter(id: string): Record<string, unknown> | null {
	if (validId(id)) {
		return { _id: id };
	}
	return DIGITS_RE.test(id) ? { legacyId: Number(id) } : null;
}

export async function getBlog(
	id: string,
	viewer: (Viewer & { steamId: string }) | null,
	isEditor: boolean
): Promise<BlogDetail> {
	const filter = blogFilter(id);
	if (!filter) {
		throw socialNotFound("Blog post not found");
	}
	const blog = await BlogPostModel.findOne(filter).lean();
	if (!(blog && (isPublished(blog) || isEditor))) {
		throw socialNotFound("Blog post not found");
	}
	const [authors, previous, patch, likes] = await Promise.all([
		loadAuthors([blog.authorId]),
		BlogPostModel.findOne({
			...PUBLISHED,
			publishedAt: { ...PUBLISHED.publishedAt, $lt: blog.publishedAt },
		})
			.sort("-publishedAt")
			.select("title")
			.lean(),
		blog.patchId
			? PatchModel.findOne({
					_id: blog.patchId,
					...(isEditor ? {} : PUBLISHED),
				})
					.select("number banner visible")
					.lean()
			: Promise.resolve(null),
		likeState(blog.feedPostId, viewer),
	]);
	return {
		...toBlogCard(blog),
		author: blog.authorId ? (authors.get(String(blog.authorId)) ?? null) : null,
		content: blog.content ?? "",
		description: excerpt(blog.content ?? "", 500),
		feedPostId: likes.feedPostId,
		html: renderContentMarkdown(blog.content ?? ""),
		likeCount: likes.likeCount,
		liked: likes.liked,
		patch: patch
			? {
					banner: patch.banner ?? "",
					number: patch.number,
					visible: Boolean(patch.visible),
				}
			: null,
		previous: previous
			? { id: String(previous._id), title: previous.title ?? "" }
			: null,
		readingTime: estimateReadingTime(blog.content ?? ""),
		viewCount: blog.viewCount ?? 0,
	};
}

export interface BlogInput {
	banner: string;
	content: string;
	/** Linked patch number (legacy patch_id), empty for none. */
	patchNumber?: string | null;
	pinned: boolean;
	title: string;
	visible: boolean;
}

/** The patch a post links to; 400 when there is no such number. */
export async function patchIdFromNumber(number?: string | null) {
	if (!number) {
		return null;
	}
	const patch = await PatchModel.findOne({ number }).select("_id").lean();
	if (!patch) {
		throw new SocialError(400, "PATCH_NOT_FOUND", `Patch ${number} not found`);
	}
	return patch._id;
}

/**
 * The post, under `author`'s name, and its feed post when it goes public at
 * once. Also how a writer's draft becomes a post (./blog-drafts-review.ts).
 * Call `announcePublished` after the transaction committed.
 */
export async function insertBlog(
	author: { id: string; steamId: string },
	input: Omit<BlogInput, "patchNumber">,
	patchId: mongoose.Types.ObjectId | null,
	session: mongoose.ClientSession
): Promise<string> {
	const now = new Date();
	const [blog] = await BlogPostModel.create(
		[
			{
				authorId: new ObjectId(author.id),
				authorSteamId: author.steamId,
				banner: input.banner,
				content: input.content,
				patchId: patchId ?? undefined,
				pinned: input.pinned,
				publishedAt: now,
				title: input.title,
				visible: input.visible,
			},
		],
		{ session }
	);
	if (!blog) {
		throw new Error("Blog not created");
	}
	if (input.visible) {
		const feedPostId = await createFeedPost(blog._id, session);
		await BlogPostModel.updateOne(
			{ _id: blog._id },
			{ $set: { feedPostId } },
			{ session }
		);
	}
	return String(blog._id);
}

/** blog.php post_blog (now editor-only — legacy had no auth check). */
export async function createBlog(
	viewer: Viewer & { steamId: string },
	input: BlogInput
) {
	const patchId = await patchIdFromNumber(input.patchNumber);
	const id = await withTransaction((session) =>
		insertBlog(viewer, input, patchId, session)
	);
	if (input.visible) {
		await announcePublished(id);
	}
	return id;
}

/** blog.php update_blog: first publish resets the date and announces in the feed. */
export async function updateBlog(id: string, input: BlogInput) {
	if (!validId(id)) {
		throw socialNotFound("Blog post not found");
	}
	const patchId = await patchIdFromNumber(input.patchNumber);
	const published = await withTransaction(async (session) => {
		const blog = await BlogPostModel.findById(id).session(session).lean();
		if (!blog) {
			throw socialNotFound("Blog post not found");
		}
		const publishing = !blog.visible && input.visible;
		const set: Record<string, unknown> = {
			banner: input.banner,
			content: input.content,
			patchId: patchId ?? null,
			pinned: input.pinned,
			title: input.title,
			updatedAt: new Date(),
			visible: input.visible,
		};
		if (publishing) {
			set.publishedAt = new Date();
			if (!blog.feedPostId) {
				set.feedPostId = await createFeedPost(blog._id, session);
			}
		}
		await BlogPostModel.updateOne(
			{ _id: blog._id },
			{ $set: set },
			{ session }
		);
		if (Boolean(blog.visible) !== input.visible) {
			await showFeedPosts(blog, input.visible, session);
		}
		return publishing;
	});
	if (published) {
		// Draft → visible; no-op when it was announced before.
		await announcePublished(id);
	}
}

/**
 * POST /blog/:id/view: count a unique view for a signed-in reader. Detail GETs
 * stay side-effect free (SSR re-renders, prefetching and crawlers no longer
 * inflate the counter). Returns the current view count.
 */
export async function recordBlogView(
	id: string,
	viewer: (Viewer & { steamId: string }) | null
): Promise<number> {
	const filter = blogFilter(id);
	const blog = filter
		? await BlogPostModel.findOne({ ...filter, ...PUBLISHED })
				.select("_id")
				.lean()
		: null;
	if (!blog) {
		throw socialNotFound("Blog post not found");
	}
	await recordView("blog", blog._id, viewer);
	const fresh = await BlogPostModel.findById(blog._id)
		.select("viewCount")
		.lean();
	return fresh?.viewCount ?? 0;
}

/* ------------------------------ home / news ------------------------------- */

/** How many of the newest updates and blog posts the home panel carries (#997). */
const LATEST_NEWS = 5;

/**
 * The home panel's updates and blog: the newest updates of the list, the
 * newest visible blog posts and the pinned ones. Several of each (#997), so
 * the home widget can list the latest few, not only the newest one.
 */
export async function newsHighlights() {
	const [latestBlogs, pinnedBlogs, updates] = await Promise.all([
		BlogPostModel.find(PUBLISHED)
			.sort("-publishedAt")
			.limit(LATEST_NEWS)
			.select("title banner publishedAt pinned visible")
			.lean(),
		BlogPostModel.find({ ...PUBLISHED, pinned: true })
			.sort("-publishedAt")
			.limit(5)
			.select("title banner publishedAt pinned visible")
			.lean(),
		listUpdates({ page: 1, sort: "newest" }),
	]);
	const seen = new Set<string>();
	const blogs = [...latestBlogs, ...pinnedBlogs]
		.map(toBlogCard)
		.filter(({ id }) => !seen.has(id) && seen.add(id));
	return { blogs, updates: updates.items.slice(0, LATEST_NEWS) };
}
