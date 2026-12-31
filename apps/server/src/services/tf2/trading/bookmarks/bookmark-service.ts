// Bookmarked trades, the way TF2 Outpost had them: a signed-in trader's own
// list, at most MAX_BOOKMARKS. A bookmark is set with its wanted state, so a
// retry never flips it back, and it outlives the post being hidden (the row
// then reads `post: null` until the trader removes it).

import {
	type Bookmark,
	type BookmarkIds,
	type BookmarkImport,
	type BookmarkImportResult,
	type BookmarkList,
	type BookmarkState,
	MAX_BOOKMARKS,
} from "@hype/contracts/tf2-trading/bookmarks";
import type { PostKind } from "@hype/contracts/tf2-trading/posts";
import { cursorWindow } from "@hype/contracts/tf2-trading/query";
import {
	type Tf2BookmarkDoc,
	type Tf2PostDoc,
	Tf2TradeBookmarkModel,
	Tf2TradePostModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import {
	type CursorPage,
	cursorFilter,
	cursorPage,
} from "@hype/db/lib/pagination";

import { canSeePost, type TradingActor } from "../access";
import { Tf2TradingError } from "../errors";
import { assertMaxItems } from "../limits";
import { asFilter, loadVisiblePost } from "../posts/post-store";
import { loadPostContext } from "../posts/present";
import { presentAnyPost } from "../posts/present-any";

function limitError(): Tf2TradingError {
	return new Tf2TradingError(
		409,
		"BOOKMARK_LIMIT",
		`You have the most bookmarks allowed (${MAX_BOOKMARKS}); remove one first`
	);
}

function countOf(userId: string): Promise<number> {
	return Tf2TradeBookmarkModel.countDocuments(
		asFilter<Tf2BookmarkDoc>({ userId })
	);
}

/**
 * Sets or clears the trader's bookmark on a post. Adding needs a post the
 * trader can see (404 otherwise); removing always works, so a bookmark on a
 * post that was hidden since can still be cleared.
 */
export async function setBookmark(
	kind: PostKind,
	postId: string,
	actor: TradingActor,
	bookmarked: boolean,
	now: Date
): Promise<BookmarkState> {
	// SECURITY PASS: the bookmark is always the session user's own (userId from the actor)
	const own = asFilter<Tf2BookmarkDoc>({ postId, userId: actor.userId });
	if (!bookmarked) {
		await Tf2TradeBookmarkModel.deleteOne(own);
		return { bookmarked: false, postId };
	}
	const post = await loadVisiblePost<Tf2PostDoc>(kind, postId, actor);
	if (await Tf2TradeBookmarkModel.exists(own)) {
		return { bookmarked: true, postId };
	}
	if ((await countOf(actor.userId)) >= MAX_BOOKMARKS) {
		throw limitError();
	}
	try {
		await Tf2TradeBookmarkModel.create({
			createdAt: now,
			kind,
			postId: post._id,
			userId: actor.userId,
		});
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			// Set twice at once: it is bookmarked either way.
			return { bookmarked: true, postId };
		}
		throw error;
	}
	// Bookmarks set at once all pass the count above; the one over the cap goes.
	if ((await countOf(actor.userId)) > MAX_BOOKMARKS) {
		await Tf2TradeBookmarkModel.deleteOne(own);
		throw limitError();
	}
	return { bookmarked: true, postId };
}

/**
 * Takes over bookmarks a browser kept while signed out, newest first. Ids that
 * name no post the trader can see are skipped; ids already bookmarked count as
 * neither. Refused as a whole when it would pass the cap.
 */
export async function importBookmarks(
	actor: TradingActor,
	input: BookmarkImport,
	now: Date
): Promise<BookmarkImportResult> {
	assertMaxItems(input.ids, MAX_BOOKMARKS, "ids");
	const ids = [...new Set(input.ids.map((id) => id.toLowerCase()))];
	const [posts, existing] = await Promise.all([
		Tf2TradePostModel.find(asFilter<Tf2PostDoc>({ _id: { $in: ids } }), {
			hidden: 1,
			kind: 1,
			ownerId: 1,
		}).lean<Pick<Tf2PostDoc, "_id" | "hidden" | "kind" | "ownerId">[]>(),
		Tf2TradeBookmarkModel.find(
			asFilter<Tf2BookmarkDoc>({ userId: actor.userId }),
			{ postId: 1 }
		).lean<Pick<Tf2BookmarkDoc, "postId">[]>(),
	]);
	const kept = new Set(existing.map((bookmark) => bookmark.postId.toString()));
	// SECURITY PASS: hidden posts cannot be probed or bookmarked through an import
	const visible = posts.filter((post) => canSeePost(post, actor));
	const fresh = visible.filter((post) => !kept.has(post._id.toString()));
	if (kept.size + fresh.length > MAX_BOOKMARKS) {
		throw limitError();
	}
	if (fresh.length > 0) {
		// The posts come in the database's order. Each id gets an earlier time
		// than the one before it, so the list keeps the browser's order.
		const place = new Map(ids.map((id, index) => [id, index]));
		const rows = fresh.map((post) => ({
			createdAt: new Date(
				now.getTime() - (place.get(post._id.toString()) ?? 0)
			),
			kind: post.kind,
			postId: post._id,
			userId: actor.userId,
		}));
		try {
			await Tf2TradeBookmarkModel.insertMany(rows, { ordered: false });
		} catch (error) {
			// The same import sent twice at once: the rows are there either way.
			if (!isDuplicateKeyError(error)) {
				throw error;
			}
		}
	}
	return { added: fresh.length, skipped: ids.length - visible.length };
}

/** Every post id the trader has bookmarked, newest first. */
export async function bookmarkIds(actor: TradingActor): Promise<BookmarkIds> {
	const bookmarks = await Tf2TradeBookmarkModel.find(
		asFilter<Tf2BookmarkDoc>({ userId: actor.userId }),
		{ postId: 1 }
	)
		.sort("-createdAt -_id")
		.limit(MAX_BOOKMARKS)
		.lean<Pick<Tf2BookmarkDoc, "postId">[]>();
	return { ids: bookmarks.map((bookmark) => bookmark.postId.toString()) };
}

/**
 * The trader's bookmarks, newest first, each with its post as the trader may
 * see it now: null once a moderator hid it or it is gone.
 */
export async function listBookmarks(
	actor: TradingActor,
	query: BookmarkList
): Promise<CursorPage<Bookmark>> {
	const { cursor, limit } = cursorWindow(query);
	const scoped = {
		userId: actor.userId,
		...(query.kind ? { kind: query.kind } : {}),
	};
	const after = cursorFilter(cursor, "createdAt", -1);
	const docs = await Tf2TradeBookmarkModel.find(
		asFilter<Tf2BookmarkDoc>(cursor ? { $and: [scoped, after] } : scoped)
	)
		.sort("-createdAt -_id")
		.limit(limit + 1)
		.lean<Tf2BookmarkDoc[]>()
		.exec();
	const page = cursorPage(docs, limit, (doc) => ({
		id: doc._id,
		v: doc.createdAt,
	}));
	const posts = await Tf2TradePostModel.find(
		asFilter<Tf2PostDoc>({
			_id: { $in: page.items.map((bookmark) => bookmark.postId) },
		})
	).lean<Tf2PostDoc[]>();
	// SECURITY PASS: a bookmark never shows a post its holder may not see
	const visible = posts.filter((post) => canSeePost(post, actor));
	const context = await loadPostContext(visible, actor);
	const byId = new Map(
		visible.map((post) => [post._id.toString(), presentAnyPost(post, context)])
	);
	return {
		items: page.items.map((bookmark) => ({
			bookmarkedAt: bookmark.createdAt.toISOString(),
			kind: bookmark.kind,
			post: byId.get(bookmark.postId.toString()) ?? null,
			postId: bookmark.postId.toString(),
		})),
		nextCursor: page.nextCursor,
	};
}
