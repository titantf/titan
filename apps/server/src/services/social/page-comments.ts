// The comments of a page that is no post (#1636): an event, a map, a coinflip
// (./page-threads). They are the same comments as under a post (./comments);
// the page's row in `social_posts` they hang under is made with the first one.
import type { CommentPageType } from "@hype/contracts/comment-pages";
import {
	mongoose,
	PostModel,
	PostSubscriptionModel,
	WITH_PAGE_THREADS,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { commentsPageOf } from "./comment-list";
import { type AddCommentResult, addComment } from "./comments";
import { socialNotFound } from "./errors";
import { canReadPage, loadPage, type PageFacts } from "./page-threads";
import { retryOnDuplicate } from "./post-reactions";
import { commentsClosed } from "./reply-rules";
import type { Viewer } from "./viewer";

/** The page, or 404 when the viewer may not open it. */
async function readablePage(
	type: CommentPageType,
	id: string,
	viewer: Viewer | null
): Promise<PageFacts> {
	const page = await loadPage(type, id);
	if (!(page && canReadPage(page, viewer))) {
		throw socialNotFound("Page not found");
	}
	return page;
}

/** GET /pages/:type/:id/comments: as `listCommentsPage`, empty without a row. */
export async function listPageComments(
	type: CommentPageType,
	id: string,
	viewer: Viewer | null,
	cursor?: string
) {
	const page = await readablePage(type, id, viewer);
	const thread = await PostModel.findOne(
		{ pageId: page.id, pageType: type },
		null,
		WITH_PAGE_THREADS
	).lean();
	return commentsPageOf(
		thread ?? {
			_id: new mongoose.Types.ObjectId(),
			authorId: page.ownerId,
			kind: "page",
			pageId: page.id,
			pageType: type,
		},
		viewer,
		cursor
	);
}

/** The id of the page's row, made now when it has none; its owner follows it. */
export async function ensureThread(
	type: CommentPageType,
	{ id, ownerId }: Pick<PageFacts, "id" | "ownerId">
): Promise<string> {
	const key = { pageId: id, pageType: type };
	const find = () => PostModel.findOne(key, "_id", WITH_PAGE_THREADS).lean();
	const found = await find();
	if (found) {
		return String(found._id);
	}
	// Two first comments at once: the second finds the row of the first.
	return await retryOnDuplicate(async () => {
		const existing = await find();
		if (existing) {
			return String(existing._id);
		}
		return await withTransaction(async (session) => {
			const [thread] = await PostModel.create(
				[{ ...key, ...(ownerId ? { authorId: ownerId } : {}), kind: "page" }],
				{ session }
			);
			if (!thread) {
				throw new Error("Page thread not created");
			}
			if (ownerId) {
				await PostSubscriptionModel.create(
					[{ postId: thread._id, userId: ownerId }],
					{ session }
				);
			}
			return String(thread._id);
		});
	});
}

/** POST /pages/:type/:id/comments: `addComment` under the page's row. */
export async function addPageComment(
	viewer: Viewer & { steamId: string },
	type: CommentPageType,
	id: string,
	content: string,
	replyTo?: string
): Promise<AddCommentResult> {
	const page = await readablePage(type, id, viewer);
	if (page.closed) {
		throw commentsClosed();
	}
	return await addComment(
		viewer,
		await ensureThread(type, page),
		content,
		replyTo
	);
}
