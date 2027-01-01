// Drafts of posts, threads and comments (#240): list, save and delete. Every query names the
// writer, so nobody reaches another player's draft, staff included.
import type { PostDraft, PostDraftBody } from "@hype/contracts/post-drafts";
import type { ReplyAudience } from "@hype/contracts/social";
import {
	COMMENT_DRAFT_MAX,
	type DraftKind,
	POST_DRAFT_MAX,
	type PostAudience,
	type ThreadDraftPart,
} from "@hype/contracts/social-limits";
import { type mongoose, PostDraftModel } from "@hype/db";

import { loadAuthors, unknownAuthor } from "./authors";
import { removeUnusedPictures } from "./draft-pictures";
import { isDuplicateKey, SocialError, socialNotFound } from "./errors";
import { userBySteamId } from "./follows";

type ObjectId = mongoose.Types.ObjectId;

interface DraftRow {
	_id: string;
	allowReactions?: boolean | null;
	approveReplies?: boolean;
	audience?: PostAudience;
	box?: string | null;
	cardOff?: string | null;
	guestbookOfId?: ObjectId | null;
	kind?: DraftKind;
	pictures: string[];
	replyAudience?: ReplyAudience;
	replyTo?: string | null;
	text: string;
	thread?: ThreadDraftPart | null;
	updatedAt: Date;
}

type Owners = Awaited<ReturnType<typeof loadAuthors>>;

function toDraft(row: DraftRow, owners: Owners): PostDraft {
	// A guestbook whose player is gone stays a guestbook draft, so it can
	// never turn into an ordinary post.
	const ownerId = row.guestbookOfId ? String(row.guestbookOfId) : null;
	const owner = ownerId
		? (owners.get(ownerId) ?? unknownAuthor(ownerId))
		: null;
	return {
		allowReactions: row.allowReactions ?? row.kind === "thread",
		approveReplies: row.approveReplies ?? false,
		audience: row.audience ?? "public",
		box: row.box ?? null,
		cardOff: row.cardOff ?? null,
		guestbook: owner ? { name: owner.name, steamId: owner.steamId } : null,
		id: row._id,
		kind: row.kind ?? "post",
		pictures: row.pictures,
		replyAudience: row.replyAudience ?? "anyone",
		replyTo: row.replyTo ?? null,
		text: row.text,
		thread: row.thread ?? null,
		updatedAt: row.updatedAt.toISOString(),
	};
}

async function listed(
	where: {
		box?: { $ne: null };
		kind?: DraftKind | { $nin: DraftKind[] };
		userId: ObjectId;
	},
	limit: number
): Promise<{ items: PostDraft[] }> {
	const rows = await PostDraftModel.find(where)
		.sort({ updatedAt: -1, _id: -1 })
		.limit(limit)
		.lean<DraftRow[]>();
	const owners = await loadAuthors(rows.map((row) => row.guestbookOfId));
	return { items: rows.map((row) => toDraft(row, owners)) };
}

/** The writer's drafts of posts or of threads, last saved first. */
export const listDrafts = (userId: ObjectId, kind: "post" | "thread") =>
	// A row from before the kinds is a post.
	listed(
		{ kind: kind === "post" ? { $nin: ["comment", "thread"] } : kind, userId },
		POST_DRAFT_MAX
	);

/** What the writer has in the boxes of the site, last saved first. */
export const listBoxDrafts = (userId: ObjectId) =>
	listed({ box: { $ne: null }, userId }, COMMENT_DRAFT_MAX + POST_DRAFT_MAX);

async function assertRoom(userId: ObjectId, id: string): Promise<void> {
	const [known, count] = await Promise.all([
		PostDraftModel.exists({ _id: id, userId }),
		PostDraftModel.countDocuments({ kind: { $ne: "comment" }, userId }),
	]);
	if (!known && count >= POST_DRAFT_MAX) {
		throw new SocialError(
			409,
			"DRAFT_LIMIT",
			`You can keep ${POST_DRAFT_MAX} drafts. Delete one to save another.`
		);
	}
}

/** Half-written comments have no list to tidy up: the oldest ones go. */
async function dropOldComments(userId: ObjectId): Promise<void> {
	const rows = await PostDraftModel.find({ kind: "comment", userId })
		.sort({ updatedAt: -1, _id: -1 })
		.skip(COMMENT_DRAFT_MAX)
		.select({ pictures: 1 })
		.lean<Pick<DraftRow, "_id" | "pictures">[]>();
	if (rows.length > 0) {
		await PostDraftModel.deleteMany({
			_id: { $in: rows.map((row) => row._id) },
			userId,
		});
		await removeUnusedPictures(
			userId,
			rows.flatMap((row) => row.pictures)
		);
	}
}

/**
 * Saves draft `id` as it stands now: makes it, or replaces its content. An
 * upload this save took out goes, unless something else uses it.
 */
export async function saveDraft(
	userId: ObjectId,
	id: string,
	body: PostDraftBody
): Promise<PostDraft> {
	const [guestbookOf] = await Promise.all([
		body.guestbookSteamId === null
			? null
			: userBySteamId(body.guestbookSteamId),
		body.kind === "comment" ? null : assertRoom(userId, id),
	]);
	const content = {
		allowReactions: body.allowReactions ?? body.kind === "thread",
		approveReplies: body.approveReplies,
		audience: body.audience,
		box: body.box,
		cardOff: body.cardOff,
		guestbookOfId: guestbookOf?.userId ?? null,
		kind: body.kind,
		pictures: body.pictures,
		replyAudience: body.replyAudience,
		replyTo: body.replyTo,
		text: body.text,
		thread: body.thread,
		updatedAt: new Date(),
	};
	// Answers the draft as it was before, to see which pictures it lost.
	const write = (upsert: boolean) =>
		PostDraftModel.findOneAndUpdate(
			{ _id: id, userId },
			{ $set: content },
			{ returnDocument: "before", upsert }
		).lean<DraftRow>();
	let before: DraftRow | null;
	try {
		before = await write(true);
	} catch (error) {
		if (!isDuplicateKey(error)) {
			throw error;
		}
		// The id exists: the same writer's first save sent twice at once, or
		// another player's draft, which this does not match.
		before = await write(false);
		if (!before) {
			throw socialNotFound("That draft was not found.");
		}
	}
	if (!before && body.kind === "comment") {
		await dropOldComments(userId);
	}
	const kept = new Set(body.pictures);
	await removeUnusedPictures(
		userId,
		(before?.pictures ?? []).filter((url) => !kept.has(url))
	);
	const owners = await loadAuthors([content.guestbookOfId]);
	return toDraft({ _id: id, ...content }, owners);
}

/**
 * Deletes the writer's draft `id`; fine when it is already gone. Its pictures
 * go too when nothing else uses them, unless it was `posted`.
 */
export async function deleteDraft(
	userId: ObjectId,
	id: string,
	{ posted }: { posted: boolean }
): Promise<void> {
	const row = await PostDraftModel.findOneAndDelete({
		_id: id,
		userId,
	}).lean<DraftRow>();
	if (row && !posted) {
		await removeUnusedPictures(userId, row.pictures);
	}
}
