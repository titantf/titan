// Edit history (#908) of posts, post comments, forum threads and forum
// replies. Every edit keeps the version it replaced (content_revisions);
// a fix the author makes within 2 minutes of posting is kept for staff only
// and adds no "Edited" label. A deleted item's history is for staff only.

import type {
	EditHistory,
	EditTarget,
	EditVersion,
} from "@hype/contracts/revisions";
import {
	ForumCommentModel,
	ForumThreadModel,
	type mongoose,
	PostModel,
	ReplyModel,
	RevisionModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_PAGE_THREADS,
} from "@hype/db";
import { guildPostAccess } from "../guilds/post-access";
import { loadAuthors } from "./authors";
import type { CommentLean } from "./comment-serialize";
import { contentText } from "./content-text";
import { socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";
import { isModerator, type Viewer } from "./viewer";

type Id = mongoose.Types.ObjectId | string;

/** Fixes this soon after posting add no visible revision. */
export const QUICK_EDIT_MS = 120_000;

export interface RevisionInput {
	/** The item's author. */
	authorId: Id;
	/** When the item was posted. */
	createdAt: Date;
	/** Who edits it now. */
	editorId: Id;
	/** The text being replaced. */
	message: string;
	session?: mongoose.ClientSession | null;
	targetId: Id;
	targetType: EditTarget;
	/** Forum threads: the title being replaced. */
	title?: string;
}

/**
 * Keeps the version an edit replaces. `quick`: the author fixed it within
 * 2 minutes of posting and nothing visible was kept before, so the caller
 * leaves the "Edited" label off.
 */
export async function recordRevision(
	input: RevisionInput
): Promise<{ quick: boolean }> {
	const moderator = String(input.editorId) !== String(input.authorId);
	const quick =
		!moderator &&
		Date.now() - input.createdAt.getTime() < QUICK_EDIT_MS &&
		!(await RevisionModel.exists({
			quick: false,
			targetId: input.targetId,
			targetType: input.targetType,
		}).session(input.session ?? null));
	await RevisionModel.create(
		[
			{
				authorId: input.authorId,
				editorId: input.editorId,
				message: input.message,
				moderator,
				quick,
				targetId: input.targetId,
				targetType: input.targetType,
				...(input.title === undefined ? {} : { title: input.title }),
			},
		],
		{ session: input.session ?? null }
	);
	return { quick };
}

interface Item {
	authorId: Id;
	createdAt: Date;
	deleted: boolean;
	message: string;
	title: string | null;
}

const notFound = () => socialNotFound("Not found");

/** A post the viewer may read (guilds/post-access), or null. */
async function readablePost(postId: Id, viewer: Viewer | null) {
	const post = await PostModel.findById(
		postId,
		"authorId createdAt deleted guestbookOfId guildId guildOnly legacyId legacyTextFixedAt legacyWallId message pageId pageType",
		{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK, ...WITH_PAGE_THREADS }
	).lean();
	if (!post || (await guildPostAccess(post, viewer)) === "none") {
		return null;
	}
	return post;
}

async function loadItem(
	type: EditTarget,
	id: string,
	viewer: Viewer | null
): Promise<Item | null> {
	if (type === "post" || type === "comment") {
		const comment =
			type === "comment"
				? await ReplyModel.findById(
						id,
						"authorId createdAt deleted legacyCommentId legacyTextFixedAt message postId"
					).lean<CommentLean & { deleted?: number }>()
				: null;
		const post = await readablePost(comment ? comment.postId : id, viewer);
		const row = type === "comment" ? comment : post;
		if (!(post && row?.authorId)) {
			return null;
		}
		return {
			authorId: row.authorId,
			createdAt: row.createdAt,
			deleted: Boolean(row.deleted) || Boolean(post.deleted),
			message: contentText(row),
			title: null,
		};
	}
	if (type === "thread") {
		const thread = await ForumThreadModel.findById(
			id,
			"authorId createdAt deleted message title"
		).lean();
		return thread?.authorId
			? {
					authorId: thread.authorId,
					createdAt: thread.createdAt,
					deleted: Boolean(thread.deleted),
					message: thread.message ?? "",
					title: thread.title ?? "",
				}
			: null;
	}
	return loadReply(id);
}

async function loadReply(id: string): Promise<Item | null> {
	const reply = await ForumCommentModel.findById(
		id,
		"authorId createdAt deleted message parentId threadId"
	).lean();
	const thread = reply
		? await ForumThreadModel.findById(reply.threadId, "deleted").lean()
		: null;
	// A deleted comment takes the replies under it off the page.
	const parent = reply?.parentId
		? await ForumCommentModel.findById(reply.parentId, "deleted").lean()
		: null;
	return reply && thread
		? {
				authorId: reply.authorId,
				createdAt: reply.createdAt,
				deleted: [reply, thread, parent].some((row) => row?.deleted),
				message: reply.message ?? "",
				title: null,
			}
		: null;
}

/**
 * Every version of an item, oldest first, for anyone who can read it. Staff
 * also get the versions a quick fix replaced and the history of deleted items.
 */
export async function editHistory(
	type: EditTarget,
	id: string,
	viewer: Viewer | null
): Promise<EditHistory> {
	if (!isObjectIdString(id)) {
		throw notFound();
	}
	const staff = isModerator(viewer);
	const item = await loadItem(type, id, viewer);
	if (!item || (item.deleted && !staff)) {
		throw notFound();
	}
	const rows = await RevisionModel.find({ targetId: id, targetType: type })
		.sort({ createdAt: 1, _id: 1 })
		.lean();
	const authors = await loadAuthors([
		item.authorId,
		...rows.map((r) => r.editorId),
	]);
	const who = (userId: Id) => {
		const a = authors.get(String(userId));
		return a ? { avatar: a.avatar, id: a.id, name: a.name } : null;
	};
	// Version i was written by the edit before it (the first: the post itself).
	const versions: EditVersion[] = [
		...rows.map((r) => ({
			message: r.message ?? "",
			quick: r.quick,
			title: r.title ?? null,
		})),
		{ message: item.message, quick: false, title: item.title },
	].map((v, i) => {
		const by = i === 0 ? null : rows[i - 1];
		return {
			at: (by ? by.createdAt : item.createdAt).toISOString(),
			current: i === rows.length,
			editor: who(by ? by.editorId : item.authorId),
			message: v.message,
			moderator: Boolean(by?.moderator),
			quick: v.quick,
			title: v.title,
		};
	});
	return {
		deleted: item.deleted,
		versions: staff ? versions : versions.filter((v) => !v.quick),
	};
}
