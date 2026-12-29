// Forum threads and posts in a text (#1757): who wrote them and how much they
// are talked about. What a removed one said stays unsaid, and so does a post
// for a guild only (its model leaves those out) or of a player this reader
// has blocked. Their threads are not suggested to this reader either.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { DELETED, ForumThreadModel, type mongoose, PostModel } from "@hype/db";

import { loadUserCards, type UserCard } from "../../core/user-cards";
import { blockedIdsOf } from "../block-checks";
import { contentPreview, loadContentRenderContext } from "../content-text";
import { isDisplayablePost } from "../post-visibility";
import {
	byRefs,
	cardOf,
	count,
	type PageBody,
	type PageFind,
	type PageSource,
	searchIn,
} from "./source";

type Id = mongoose.Types.ObjectId;

const TITLE_LENGTH = 80;

const nameOf = (card: UserCard | undefined): string =>
	plainPlayerName(card?.name);

const byLine = (card: UserCard | undefined) => {
	const name = nameOf(card);
	return name ? [{ label: "By", value: name }] : [];
};

/* --------------------------------- threads -------------------------------- */

interface ThreadRow {
	_id: Id;
	answerId?: Id | null;
	archivedAt?: Date | null;
	authorId: Id;
	commentCount?: number | null;
	legacyId?: number | string | null;
	locked?: boolean | null;
	title: string;
	viewCount?: number | null;
}

const THREAD_FIELDS = {
	answerId: 1,
	archivedAt: 1,
	authorId: 1,
	commentCount: 1,
	legacyId: 1,
	locked: 1,
	title: 1,
	viewCount: 1,
} as const;

function threadStatus(row: ThreadRow): string {
	if (row.archivedAt) {
		return "Archived";
	}
	if (row.answerId) {
		return "Solved";
	}
	return row.locked ? "Locked" : "";
}

function threadBody(row: ThreadRow, author: UserCard | undefined): PageBody {
	const status = threadStatus(row);
	return cardOf({
		facts: [
			...byLine(author),
			...(status ? [{ label: "Status", value: status }] : []),
			{ label: "Replies", value: count(row.commentCount ?? 0) },
			{ label: "Views", value: count(row.viewCount ?? 0) },
		],
		image: author?.avatar || null,
		title: row.title,
	});
}

/** The threads somebody wrote in last. */
async function activeThreads(
	userId: string | null,
	limit: number
): Promise<PageFind[]> {
	const rows = await ForumThreadModel.find({
		authorId: { $nin: await blockedIdsOf(userId) },
		deleted: DELETED.visible,
	})
		.sort({ lastActivityAt: -1 })
		.limit(limit)
		.select(THREAD_FIELDS)
		.lean<ThreadRow[]>();
	const authors = await loadUserCards(rows.map((row) => row.authorId));
	return rows.map((row) => ({
		description: nameOf(authors.get(String(row.authorId))),
		image: null,
		item: null,
		ref: String(row._id),
		title: row.title,
	}));
}

const findThreads = searchIn("thread", "forum");

export const threadPages: PageSource = {
	cards: async (refs) => {
		const rows = await ForumThreadModel.find({
			...byRefs(refs, "legacyId"),
			deleted: DELETED.visible,
		})
			.select(THREAD_FIELDS)
			.lean<ThreadRow[]>();
		const authors = await loadUserCards(rows.map((row) => row.authorId));
		return new Map(
			rows.flatMap((row): [string, PageBody][] => {
				const body = threadBody(row, authors.get(String(row.authorId)));
				return [
					[String(row._id), body],
					[String(row.legacyId ?? ""), body],
				];
			})
		);
	},
	search: async (q, viewer, limit) =>
		q
			? await findThreads(q, viewer, limit)
			: await activeThreads(viewer.userId, limit),
};

/* ---------------------------------- posts --------------------------------- */

const loadPosts = async (refs: readonly string[], userId: string | null) =>
	await PostModel.find({
		_id: { $in: refs },
		authorId: { $nin: await blockedIdsOf(userId) },
		deleted: DELETED.visible,
	})
		.select({
			authorId: 1,
			commentCount: 1,
			kind: 1,
			legacyId: 1,
			legacyTextFixedAt: 1,
			likeCount: 1,
			message: 1,
			payload: 1,
			refId: 1,
		})
		.lean();

/** The newest posts players wrote. */
async function newestPosts(
	userId: string | null,
	limit: number
): Promise<PageFind[]> {
	const rows = await PostModel.find({
		authorId: { $nin: await blockedIdsOf(userId) },
		deleted: DELETED.visible,
		kind: "user",
		message: { $nin: ["", null] },
	})
		.sort({ createdAt: -1 })
		.limit(limit)
		.select({ authorId: 1, legacyId: 1, legacyTextFixedAt: 1, message: 1 })
		.lean();
	const [authors, context] = await Promise.all([
		loadUserCards(rows.map((row) => row.authorId)),
		loadContentRenderContext(rows),
	]);
	return rows.map((row) => ({
		description: nameOf(authors.get(String(row.authorId))),
		image: null,
		item: null,
		ref: String(row._id),
		title: contentPreview(row, TITLE_LENGTH, context) || "Post",
	}));
}

const findPosts = searchIn("post", "activity");

export const postPages: PageSource = {
	cards: async (refs, { userId }) => {
		const rows = (await loadPosts(refs, userId)).filter(isDisplayablePost);
		const [authors, context] = await Promise.all([
			loadUserCards(rows.map((row) => row.authorId)),
			loadContentRenderContext(rows),
		]);
		return new Map(
			rows.map((row): [string, PageBody] => {
				const author = authors.get(String(row.authorId));
				// The site's own posts (a drop, a sale) are drawn, not written.
				const text =
					(row.kind ?? "user") === "user"
						? contentPreview(row, TITLE_LENGTH, context)
						: "";
				return [
					String(row._id),
					cardOf({
						facts: [
							...byLine(author),
							{ label: "Likes", value: count(row.likeCount ?? 0) },
							{ label: "Comments", value: count(row.commentCount ?? 0) },
						],
						image: author?.avatar || null,
						title: text || "Post",
					}),
				];
			})
		);
	},
	search: async (q, viewer, limit) =>
		q
			? await findPosts(q, viewer, limit)
			: await newestPosts(viewer.userId, limit),
};
