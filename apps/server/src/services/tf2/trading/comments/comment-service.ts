// Comments under a trade post, as on TF2 Outpost: who said what and when,
// with the poster's own answers marked. Plain text held to the offer rule;
// a post carries at most MAX_POST_COMMENTS visible comments. Deleting is
// soft (the row stays for the moderators' record) and nobody reads a deleted
// comment again.

import type {
	CommentDeleted,
	CommentInput,
	CommentList,
	TradeComment,
} from "@hype/contracts/tf2-trading/comments";
import {
	MAX_COMMENT_LENGTH,
	MAX_POST_COMMENTS,
} from "@hype/contracts/tf2-trading/comments";
import type { PostKind } from "@hype/contracts/tf2-trading/posts";
import { cursorWindow } from "@hype/contracts/tf2-trading/query";
import type { Tf2CommentDoc, Tf2PostDoc } from "@hype/db";
import { Tf2TradeCommentModel, Tf2TradePostModel } from "@hype/db";
import type { CursorPage } from "@hype/db/lib/pagination";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import type { SteamActor, TradingActor } from "../access";
import {
	assertCommentAuthor,
	authorsComment,
	canSeeComment,
	canSeePost,
	isModerator,
} from "../access";
import {
	assertAllowedText,
	closedError,
	invalidInput,
	notFound,
	Tf2TradingError,
} from "../errors";
import { assertMaxLength } from "../limits";
import { asFilter, isLive, loadVisiblePost } from "../posts/post-store";
import type { Traders } from "../posts/present";
import { loadFaces, traderSummary } from "../posts/present";

/** The post fields a comment's presentation and rules read. */
type PostRef = Pick<
	Tf2PostDoc,
	"_id" | "hidden" | "kind" | "ownerId" | "status"
>;

export function presentComment(
	comment: Tf2CommentDoc,
	post: Pick<Tf2PostDoc, "ownerId">,
	traders: Traders,
	viewer: TradingActor | null
): TradeComment {
	const author = traderSummary(
		comment.authorId,
		comment.authorSteamId,
		traders
	);
	return {
		author,
		body: comment.body,
		by: author.name,
		// The trade's own poster answering, tagged "Poster" on the screen.
		byOwner: comment.authorId.toString() === post.ownerId.toString(),
		editedAt: comment.editedAt?.toISOString() ?? null,
		hidden: comment.hidden,
		// SECURITY PASS: a moderator's reason is shown to moderators only
		hiddenReason:
			comment.hidden && isModerator(viewer) ? comment.hiddenReason : null,
		id: comment._id.toString(),
		postId: comment.postId.toString(),
		when: comment.createdAt.toISOString(),
	};
}

async function presentOne(
	comment: Tf2CommentDoc,
	post: Pick<Tf2PostDoc, "ownerId">,
	viewer: TradingActor | null
): Promise<TradeComment> {
	const traders = await loadFaces([comment.authorId]);
	return presentComment(comment, post, traders, viewer);
}

/** The body of a comment, held to its length and to the offer rule. */
function assertBody(body: string): void {
	if (body.trim().length === 0) {
		throw invalidInput("A comment needs some text", "body");
	}
	assertMaxLength(body, MAX_COMMENT_LENGTH, "body");
	assertAllowedText(body, "body"); // SECURITY PASS: keys and metal only
}

/**
 * A post's thread, oldest first. Hidden comments are in a moderator's read
 * only; deleted ones in nobody's. The post itself must be visible to the
 * reader (404 otherwise).
 */
export async function listComments(
	kind: PostKind,
	postId: string,
	actor: TradingActor | null,
	query: CommentList
): Promise<CursorPage<TradeComment>> {
	const post = await loadVisiblePost<Tf2PostDoc>(kind, postId, actor);
	const { cursor, limit } = cursorWindow(query);
	const scoped = {
		deleted: false,
		// SECURITY PASS: only moderators read hidden comments
		hidden: isModerator(actor) ? { $in: [false, true] } : false,
		postId: post._id,
	};
	const after = cursorFilter(cursor, "createdAt", 1);
	const docs = await Tf2TradeCommentModel.find(
		asFilter<Tf2CommentDoc>(cursor ? { $and: [scoped, after] } : scoped)
	)
		.sort("createdAt _id")
		.limit(limit + 1)
		.lean<Tf2CommentDoc[]>()
		.exec();
	const page = cursorPage(docs, limit, (doc) => ({
		id: doc._id,
		v: doc.createdAt,
	}));
	const traders = await loadFaces(page.items.map((doc) => doc.authorId));
	return {
		items: page.items.map((doc) => presentComment(doc, post, traders, actor)),
		nextCursor: page.nextCursor,
	};
}

/** Changes a post's count of visible comments by one. */
function countVisible(postId: unknown, by: 1 | -1): Promise<unknown> {
	return Tf2TradePostModel.updateOne(
		asFilter<Tf2PostDoc>(
			by === 1 ? { _id: postId } : { _id: postId, commentCount: { $gt: 0 } }
		),
		{ $inc: { commentCount: by } }
	);
}

/**
 * Adds a comment to a live, visible post. The slot is taken on the post
 * first, in one update that only applies under the cap, so comments sent at
 * once cannot push a thread past MAX_POST_COMMENTS.
 */
export async function addComment(
	kind: PostKind,
	postId: string,
	author: SteamActor,
	input: CommentInput,
	now: Date
): Promise<TradeComment> {
	assertBody(input.body);
	const post = await loadVisiblePost<Tf2PostDoc>(kind, postId, author);
	if (!isLive(post)) {
		throw closedError(kind);
	}
	if (post.hidden) {
		throw new Tf2TradingError(
			409,
			"POST_HIDDEN",
			"A moderator hid this post; it takes no comments"
		);
	}
	const slot = await Tf2TradePostModel.updateOne(
		asFilter<Tf2PostDoc>({
			_id: post._id,
			commentCount: { $lt: MAX_POST_COMMENTS },
		}),
		{ $inc: { commentCount: 1 } }
	);
	if (slot.modifiedCount === 0) {
		throw new Tf2TradingError(
			409,
			"COMMENT_LIMIT",
			`This thread is full (${MAX_POST_COMMENTS} comments)`
		);
	}
	try {
		const created = await Tf2TradeCommentModel.create({
			authorId: author.userId,
			authorSteamId: author.steamId,
			body: input.body.trim(),
			createdAt: now,
			postId: post._id,
			postKind: kind,
		});
		return presentOne(created.toObject<Tf2CommentDoc>(), post, author);
	} catch (error) {
		await countVisible(post._id, -1);
		throw error;
	}
}

interface LoadedComment {
	comment: Tf2CommentDoc;
	post: PostRef;
}

/**
 * A comment with its post. 404 when either is missing, deleted, or hidden
 * from the actor; the author still reaches their own hidden comment (to be
 * told it is locked) and moderators reach hidden ones.
 */
export async function loadComment(
	id: string,
	actor: TradingActor | null
): Promise<LoadedComment> {
	const comment = await Tf2TradeCommentModel.findOne(
		asFilter<Tf2CommentDoc>({ _id: id })
	).lean<Tf2CommentDoc>();
	if (!comment || comment.deleted) {
		throw notFound("Comment");
	}
	const post = await Tf2TradePostModel.findOne(
		asFilter<Tf2PostDoc>({ _id: comment.postId }),
		{ hidden: 1, kind: 1, ownerId: 1, status: 1 }
	).lean<PostRef>();
	// SECURITY PASS: a comment under a post the actor cannot see does not exist for them
	if (!(post && canSeePost(post, actor))) {
		throw notFound("Comment");
	}
	// SECURITY PASS: hidden comments exist for moderators and their own author only
	if (!(canSeeComment(comment, actor) || authorsComment(comment, actor))) {
		throw notFound("Comment");
	}
	return { comment, post };
}

function lockedError(): Tf2TradingError {
	return new Tf2TradingError(
		409,
		"COMMENT_LOCKED",
		"A moderator hid this comment; it cannot be changed"
	);
}

/** The author rewrites their own comment on a live post. */
export async function editComment(
	id: string,
	author: TradingActor,
	input: CommentInput,
	now: Date
): Promise<TradeComment> {
	assertBody(input.body);
	const { comment, post } = await loadComment(id, author);
	assertCommentAuthor(comment, author); // SECURITY PASS: own comments only
	if (comment.hidden) {
		throw lockedError();
	}
	if (!isLive(post)) {
		throw closedError(post.kind);
	}
	const updated = await Tf2TradeCommentModel.findOneAndUpdate(
		asFilter<Tf2CommentDoc>({
			_id: comment._id,
			authorId: author.userId,
			deleted: false,
			hidden: false,
		}),
		{ $set: { body: input.body.trim(), editedAt: now } },
		{ returnDocument: "after" }
	).lean<Tf2CommentDoc>();
	if (!updated) {
		// Hidden or deleted between the load and this update.
		throw lockedError();
	}
	return presentOne(updated, post, author);
}

/**
 * Marks a comment deleted, once: the update only applies while it is not
 * deleted, and the post's count drops only when the comment was visible.
 */
export async function markDeleted(
	comment: Tf2CommentDoc,
	by: TradingActor,
	now: Date,
	reason: string | null
): Promise<boolean> {
	const deleted = await Tf2TradeCommentModel.findOneAndUpdate(
		asFilter<Tf2CommentDoc>({ _id: comment._id, deleted: false }),
		{
			$set: {
				deleted: true,
				deletedAt: now,
				deletedBy: by.userId,
				deletedReason: reason,
			},
		},
		{ returnDocument: "before" }
	).lean<Tf2CommentDoc>();
	if (!deleted) {
		return false;
	}
	if (!deleted.hidden) {
		await countVisible(deleted.postId, -1);
	}
	return true;
}

/** The author deletes their own comment (also one a moderator hid). */
export async function deleteComment(
	id: string,
	author: TradingActor,
	now: Date
): Promise<CommentDeleted> {
	const { comment } = await loadComment(id, author);
	assertCommentAuthor(comment, author); // SECURITY PASS: own comments only
	if (!(await markDeleted(comment, author, now, null))) {
		throw notFound("Comment");
	}
	return { deleted: true, id: comment._id.toString() };
}

/**
 * A moderator hides or restores a comment. The update is keyed on the state
 * it leaves, so the post's visible count moves exactly once per change.
 */
export async function setCommentHidden(
	id: string,
	moderator: TradingActor,
	hidden: boolean,
	reason: string | null,
	now: Date
): Promise<Tf2CommentDoc> {
	const changed = await Tf2TradeCommentModel.findOneAndUpdate(
		asFilter<Tf2CommentDoc>({ _id: id, deleted: false, hidden: !hidden }),
		{
			$set: hidden
				? {
						hidden: true,
						hiddenAt: now,
						hiddenBy: moderator.userId,
						hiddenReason: reason,
					}
				: { hidden: false, hiddenAt: null, hiddenBy: null, hiddenReason: null },
		},
		{ returnDocument: "after" }
	).lean<Tf2CommentDoc>();
	if (changed) {
		await countVisible(changed.postId, hidden ? -1 : 1);
		return changed;
	}
	// Already in the wanted state: a hide may still carry a new reason.
	const same = await Tf2TradeCommentModel.findOneAndUpdate(
		asFilter<Tf2CommentDoc>({ _id: id, deleted: false, hidden }),
		hidden ? { $set: { hiddenReason: reason } } : {},
		{ returnDocument: "after" }
	).lean<Tf2CommentDoc>();
	if (!same) {
		throw notFound("Comment");
	}
	return same;
}
