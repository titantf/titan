// Content fixtures of the staff content route tests: posts, comments, wall
// comments, forum threads and replies written straight to the database (the
// public create routes are rate limited), counted the way the API counts them.
import { randomUUID } from "node:crypto";

import { call, db, oid, type TestUser } from "./staff-content-harness";

const {
	ReplyModel,
	ForumCommentModel,
	ForumTagModel,
	ForumThreadModel,
	GuestbookPostModel,
	PostModel,
} = db;

/* --------------------------------- social --------------------------------- */

export const SOCIAL_STAFF = "/api/social/staff";

export async function makePost(
	author: TestUser,
	message = `post ${randomUUID()}`
) {
	const post = await PostModel.create({
		authorId: oid(author.id),
		authorSteamId: author.steamId,
		kind: "user",
		message,
	});
	return String(post._id);
}

/** A comment on a new post of `postAuthor`, counted on the post. */
export async function makeComment(
	author: TestUser,
	postAuthor: TestUser,
	message = `comment ${randomUUID()}`
) {
	const postId = await makePost(postAuthor);
	const comment = await ReplyModel.create({
		authorId: oid(author.id),
		authorSteamId: author.steamId,
		message,
		postId: oid(postId),
	});
	await PostModel.updateOne({ _id: postId }, { $inc: { commentCount: 1 } });
	return { id: String(comment._id), postId };
}

/** A post of `author` in the guestbook of `owner` (#1552). */
export async function makeWallComment(author: TestUser, owner: TestUser) {
	const comment = await GuestbookPostModel.create({
		authorId: oid(author.id),
		authorSteamId: author.steamId,
		guestbookOfId: oid(owner.id),
		kind: "user",
		message: `wall ${randomUUID()}`,
	});
	return String(comment._id);
}

export const removeContent = (
	user: TestUser | null,
	kind: string,
	id: string,
	reason = "spam link"
) =>
	call("POST", `${SOCIAL_STAFF}/content/${kind}/${id}/remove`, user, {
		reason,
	});

export const restoreContent = (
	user: TestUser | null,
	kind: string,
	id: string,
	reason = "removed by mistake"
) =>
	call("POST", `${SOCIAL_STAFF}/content/${kind}/${id}/restore`, user, {
		reason,
	});

export interface ContentRow {
	author: { id: string; role: string; steamId: string } | null;
	can: { remove: boolean; restore: boolean };
	id: string;
	kind: string;
	message: string;
	removalReason: string | null;
	removedBy: { id: string } | null;
	state: string;
	system: boolean;
	target: { id: string } | null;
}

export interface ContentPage {
	counts: { removed: number; visible: number };
	filterAuthor: { id: string; name: string } | null;
	items: ContentRow[];
	page: number;
	pages: number;
	searchWindowDays: number | null;
	total: number;
}

/* ---------------------------------- forum --------------------------------- */

export const FORUM_STAFF = "/api/forum/staff";

export const THREAD_BODY = "thread body with **markdown**";

export async function makeThread(
	author: TestUser,
	fields: { tagIds?: string[]; title?: string } = {}
) {
	const tagIds = (fields.tagIds ?? []).map(oid);
	const thread = await ForumThreadModel.create({
		authorId: oid(author.id),
		message: THREAD_BODY,
		steamId: author.steamId,
		tagIds,
		title: fields.title ?? `thread ${randomUUID()}`,
	});
	if (tagIds.length > 0) {
		await ForumTagModel.insertMany(
			tagIds.map((categoryId) => ({ categoryId, threadId: thread._id }))
		);
	}
	return String(thread._id);
}

/** A top-level reply, counted on the thread. */
export async function makeReply(
	author: TestUser,
	threadId: string,
	message = `reply ${randomUUID()}`
) {
	const reply = await ForumCommentModel.create({
		authorId: oid(author.id),
		message,
		steamId: author.steamId,
		threadId: oid(threadId),
	});
	await ForumThreadModel.updateOne(
		{ _id: threadId },
		{ $inc: { commentCount: 1 } }
	);
	return String(reply._id);
}

/** POST /threads|replies/:id/remove|restore with a reason. */
export const act = (
	user: TestUser | null,
	what: "threads" | "replies",
	id: string,
	action: "remove" | "restore",
	reason = "breaks the rules"
) => call("POST", `${FORUM_STAFF}/${what}/${id}/${action}`, user, { reason });

export const patchThread = (user: TestUser | null, id: string, body: unknown) =>
	call("PATCH", `${FORUM_STAFF}/threads/${id}`, user, body);

export const threadOf = (id: string) => ForumThreadModel.findById(id).lean();

export interface ThreadRow {
	author: { id: string };
	can: { remove: boolean; restore: boolean };
	categories: { id: string; name: string }[];
	id: string;
	locked: boolean;
	pinned: boolean;
	removalReason: string | null;
	removedBy: { id: string } | null;
	state: string;
	title: string;
}

export interface ThreadPage {
	counts: {
		all: number;
		archived: number;
		locked: number;
		pinned: number;
		removed: number;
	};
	filterAuthor: { id: string; name: string } | null;
	items: ThreadRow[];
	total: number;
}

export interface ReplyPage {
	counts: { removed: number; visible: number };
	items: { id: string; state: string; thread: { id: string; title: string } }[];
	searchWindowDays: number | null;
	total: number;
}
