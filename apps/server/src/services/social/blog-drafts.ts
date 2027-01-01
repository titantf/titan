// A community writer's own blog drafts (#232). Every read and write here is
// bound to the author, so someone else's draft answers 404 like one that does
// not exist. Writing and sending need the writer role; reading, taking back
// and deleting their own work does not, so a player who lost the role is not
// cut off from it.
//
// Only a draft or a rejected post can change. Each write names the statuses it
// may start from in its filter, so a change that crosses with a decision by
// staff, or with sending it in another tab, is refused and never lands.
import {
	BLOG_DRAFTS_OPEN_MAX,
	type BlogDraftStatus,
	BLOG_DRAFT_ERROR_CODES as CODES,
} from "@hype/contracts/blog-drafts";
import type {
	BlogDraft,
	BlogDraftInput,
	BlogDraftList,
	BlogDraftPatch,
	BlogDraftRow,
} from "@hype/contracts/blog-drafts-schemas";
import { BlogDraftModel, BlogPostModel, mongoose } from "@hype/db";

import { patchIdFromNumber } from "./blog";
import { assertBlogWriter, isBlogWriter } from "./blog-writers";
import { PUBLISHED } from "./content-common";
import { SocialError, socialNotFound } from "./errors";

type ObjectId = mongoose.Types.ObjectId;

/** A stored draft. */
export interface DraftDoc {
	_id: ObjectId;
	authorId: ObjectId;
	authorSteamId: string;
	banner: string;
	blogPostId: ObjectId | null;
	content: string;
	createdAt: Date;
	decidedAt: Date | null;
	decidedById: ObjectId | null;
	patchNumber: string;
	rejectReason: string | null;
	status: BlogDraftStatus;
	submittedAt: Date | null;
	title: string;
	updatedAt: Date;
}

export interface DraftAuthor {
	id: string;
	steamId: string;
}

const LIST_MAX = 200;

/** Statuses its writer may change, send or delete it in. */
const OPEN: { $in: BlogDraftStatus[] } = { $in: ["draft", "rejected"] };

export const draftNotFound = () => socialNotFound("Draft not found");

const iso = (date: Date | null) => date?.toISOString() ?? null;

/** Why a draft in `status` cannot change. */
const locked = (status: BlogDraftStatus) =>
	status === "published"
		? new SocialError(
				409,
				CODES.published,
				"This post is published. Ask staff to change it."
			)
		: new SocialError(
				409,
				CODES.inReview,
				"This post is with staff. Take it back first."
			);

const changedElsewhere = () =>
	new SocialError(
		409,
		CODES.changed,
		"You changed this draft in another tab or window. Copy your text, then load the page again."
	);

const isLocked = (status: BlogDraftStatus) =>
	status === "published" || status === "review";

/** Ids of the posts among `ids` that readers can open now. */
async function livePosts(ids: (ObjectId | null)[]): Promise<Set<string>> {
	const known = ids.filter((id): id is ObjectId => id !== null);
	if (known.length === 0) {
		return new Set();
	}
	const posts = await BlogPostModel.find({ _id: { $in: known }, ...PUBLISHED })
		.select("_id")
		.lean();
	return new Set(posts.map((post) => String(post._id)));
}

const toRow = (
	doc: Omit<DraftDoc, "banner" | "content" | "patchNumber">,
	live: Set<string>
): BlogDraftRow => {
	const postId = doc.blogPostId ? String(doc.blogPostId) : null;
	return {
		blogPostId: postId && live.has(postId) ? postId : null,
		createdAt: doc.createdAt.toISOString(),
		decidedAt: iso(doc.decidedAt),
		id: String(doc._id),
		rejectReason: doc.rejectReason,
		status: doc.status,
		submittedAt: iso(doc.submittedAt),
		title: doc.title,
		updatedAt: doc.updatedAt.toISOString(),
	};
};

const toDraft = async (doc: DraftDoc): Promise<BlogDraft> => ({
	...toRow(doc, await livePosts([doc.blogPostId])),
	banner: doc.banner,
	content: doc.content,
	patchNumber: doc.patchNumber,
});

async function ownDraft(authorId: string, id: string): Promise<DraftDoc> {
	const doc = await BlogDraftModel.findOne({
		_id: id,
		authorId,
	}).lean<DraftDoc>();
	if (!doc) {
		throw draftNotFound();
	}
	return doc;
}

/** The writer's own drafts, last changed first, and whether they are one. */
export async function listOwnDrafts(authorId: string): Promise<BlogDraftList> {
	const [docs, writer] = await Promise.all([
		BlogDraftModel.find({ authorId })
			.sort({ updatedAt: -1, _id: -1 })
			.limit(LIST_MAX)
			.select("-banner -content -patchNumber")
			.lean<DraftDoc[]>(),
		isBlogWriter(authorId),
	]);
	const live = await livePosts(docs.map((doc) => doc.blogPostId));
	return { items: docs.map((doc) => toRow(doc, live)), writer };
}

export async function getOwnDraft(
	authorId: string,
	id: string
): Promise<{ draft: BlogDraft; writer: boolean }> {
	const doc = await ownDraft(authorId, id);
	const [draft, writer] = await Promise.all([
		toDraft(doc),
		isBlogWriter(authorId),
	]);
	return { draft, writer };
}

export async function createDraft(
	author: DraftAuthor,
	input: BlogDraftInput
): Promise<BlogDraft> {
	await assertBlogWriter(author.id);
	// Refuses a patch number that does not exist.
	await patchIdFromNumber(input.patchNumber);
	const open = await BlogDraftModel.countDocuments({
		authorId: author.id,
		status: { $ne: "published" },
	});
	if (open >= BLOG_DRAFTS_OPEN_MAX) {
		throw new SocialError(
			409,
			CODES.limit,
			`You have ${BLOG_DRAFTS_OPEN_MAX} drafts. Delete one first.`
		);
	}
	const doc = await BlogDraftModel.create({
		...input,
		authorId: new mongoose.Types.ObjectId(author.id),
		authorSteamId: author.steamId,
	});
	return toDraft(doc.toObject<DraftDoc>());
}

/**
 * One change to an own draft that is still open. When it is not (any more),
 * the error says what holds it. With `from`, only over the version that was
 * saved then.
 */
async function changeOpenDraft(
	authorId: string,
	id: string,
	set: Partial<DraftDoc>,
	from?: string
): Promise<BlogDraft> {
	const doc = await BlogDraftModel.findOneAndUpdate(
		{
			_id: id,
			authorId,
			status: OPEN,
			...(from ? { updatedAt: new Date(from) } : {}),
		},
		{ $set: { ...set, updatedAt: new Date() } },
		{ returnDocument: "after" }
	).lean<DraftDoc>();
	if (doc) {
		return toDraft(doc);
	}
	const now = await ownDraft(authorId, id);
	if (isLocked(now.status)) {
		throw locked(now.status);
	}
	// The same text sent again, after an answer that was lost.
	const same = Object.entries(set).every(
		([field, value]) => now[field as keyof DraftDoc] === value
	);
	if (!same) {
		throw changedElsewhere();
	}
	return toDraft(now);
}

/** Its own draft (404), the role (403), then the status (409). */
async function assertCanWrite(authorId: string, id: string): Promise<void> {
	const { status } = await ownDraft(authorId, id);
	await assertBlogWriter(authorId);
	if (isLocked(status)) {
		throw locked(status);
	}
}

/** Saves the text. A rejected post keeps its reason until it is sent again. */
export async function updateDraft(
	authorId: string,
	id: string,
	{ updatedAt, ...input }: BlogDraftPatch
): Promise<BlogDraft> {
	await assertCanWrite(authorId, id);
	await patchIdFromNumber(input.patchNumber);
	return changeOpenDraft(authorId, id, input, updatedAt);
}

/**
 * Sends a draft to staff. From here on its writer can only take it back. With
 * `from`, only the version that was saved then.
 */
export async function submitDraft(
	authorId: string,
	id: string,
	from?: string
): Promise<BlogDraft> {
	await assertCanWrite(authorId, id);
	return changeOpenDraft(
		authorId,
		id,
		{
			decidedAt: null,
			decidedById: null,
			rejectReason: null,
			status: "review",
			submittedAt: new Date(),
		},
		from
	);
}

/** Takes a post back from staff before they decided. */
export async function withdrawDraft(
	authorId: string,
	id: string
): Promise<BlogDraft> {
	const doc = await BlogDraftModel.findOneAndUpdate(
		{ _id: id, authorId, status: "review" },
		{ $set: { status: "draft", submittedAt: null, updatedAt: new Date() } },
		{ returnDocument: "after" }
	).lean<DraftDoc>();
	if (!doc) {
		const { status } = await ownDraft(authorId, id);
		throw status === "published"
			? locked(status)
			: new SocialError(
					409,
					CODES.notInReview,
					"This post is not with staff any more."
				);
	}
	return toDraft(doc);
}

export async function deleteDraft(authorId: string, id: string): Promise<void> {
	const { deletedCount } = await BlogDraftModel.deleteOne({
		_id: id,
		authorId,
		status: OPEN,
	});
	if (deletedCount === 0) {
		throw locked((await ownDraft(authorId, id)).status);
	}
}
