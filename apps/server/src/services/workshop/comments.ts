// Discussion threads on votes and workshop submissions: oldest first, cursor
// paginated (`{ items, nextCursor }`), markdown rendered server-side.

import { VoteCommentModel, WorkshopCommentModel } from "@hype/db";
import type { CursorPage } from "@hype/db/lib/pagination";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { renderContentMarkdown } from "../core/format";
import type { Actor, AuthorView, ObjectId } from "./common";
import { authorOf, loadAuthors, toObjectId } from "./common";
import { findVisibleSubmission } from "./submission-queries";
import { findVisibleVote } from "./vote-queries";

export interface CommentView {
	author: AuthorView;
	createdAt: Date;
	id: string;
	messageHtml: string;
}

export interface CommentPageQuery {
	cursor?: string;
	limit: number;
}

interface CommentDoc {
	_id: ObjectId;
	createdAt: Date;
	message: string;
	userId: ObjectId;
}

/** Mongo sort spec as a string: key order matters (createdAt, then _id). */
const OLDEST_FIRST = "createdAt _id";

async function toCommentPage(
	docs: CommentDoc[],
	limit: number
): Promise<CursorPage<CommentView>> {
	const page = cursorPage(docs, limit, (d) => ({ id: d._id, v: d.createdAt }));
	const authors = await loadAuthors(page.items.map((c) => c.userId));
	return {
		items: page.items.map((c) => ({
			author: authorOf(authors, c.userId),
			createdAt: c.createdAt,
			id: String(c._id),
			messageHtml: renderContentMarkdown(c.message),
		})),
		nextCursor: page.nextCursor,
	};
}

/* ---------------------------------- votes --------------------------------- */

/** GET /votes/:id/comments */
export async function listVoteComments(
	id: string,
	actor: Actor | null,
	{ cursor, limit }: CommentPageQuery
) {
	const vote = await findVisibleVote(id, actor);
	const docs = await VoteCommentModel.find({
		voteId: vote._id,
		...cursorFilter(cursor, "createdAt", 1),
	})
		.sort(OLDEST_FIRST)
		.limit(limit + 1)
		.lean<CommentDoc[]>();
	return toCommentPage(docs, limit);
}

/** POST /votes/:id/comments */
export async function addVoteComment(
	actor: Actor,
	id: string,
	message: string
) {
	const vote = await findVisibleVote(id, actor);
	const doc = await VoteCommentModel.create({
		message,
		steamId: actor.steamId ?? undefined,
		userId: toObjectId(actor.id),
		voteId: vote._id,
	});
	return { id: String(doc._id) };
}

/* ------------------------------- submissions ------------------------------ */

/** GET /submissions/:id/comments */
export async function listSubmissionComments(
	id: string,
	actor: Actor | null,
	{ cursor, limit }: CommentPageQuery
) {
	const doc = await findVisibleSubmission(id, actor);
	const docs = await WorkshopCommentModel.find({
		workshopId: doc._id,
		...cursorFilter(cursor, "createdAt", 1),
	})
		.sort(OLDEST_FIRST)
		.limit(limit + 1)
		.lean<CommentDoc[]>();
	return toCommentPage(docs, limit);
}

/** POST /submissions/:id/comments */
export async function addSubmissionComment(
	actor: Actor,
	id: string,
	message: string
) {
	const doc = await findVisibleSubmission(id, actor);
	const comment = await WorkshopCommentModel.create({
		message,
		steamId: actor.steamId ?? undefined,
		userId: toObjectId(actor.id),
		workshopId: doc._id,
	});
	return { id: String(comment._id) };
}
