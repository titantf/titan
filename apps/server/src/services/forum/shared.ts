// Shared helpers for forum services: viewer type, id resolution, categories,
// thread list DTOs.
import { hasRole } from "@hype/auth/lib/roles";
import type {
	ForumCategoryDto as CategoryDto,
	ThreadListItem,
} from "@hype/contracts/forum";
import {
	type ForumCategory,
	ForumCategoryModel,
	type ForumThread,
	ForumThreadModel,
} from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";
import { loadAwardCounts } from "../social/award-counts";
import { authorOf, loadAuthors } from "./authors";
import { ForumError, threadNotFound } from "./errors";
import { buildRenderContext, forumExcerpt } from "./format";
import { type ClientSession, type ObjectId, Types } from "./mongo";

export type {
	CategoryLite,
	ForumCategoryDto as CategoryDto,
	ThreadListItem,
} from "@hype/contracts/forum";

/** The signed-in user acting on the forum (from the session). */
export interface Viewer {
	id: string;
	role?: string | null;
	steamId?: string | null;
}

export const isMod = (viewer?: Viewer | null) =>
	Boolean(viewer && hasRole(viewer.role, "mod"));
/** Lock / pin: legacy master/root/admin only. */
export const isAdmin = (viewer?: Viewer | null) =>
	Boolean(viewer && hasRole(viewer.role, "admin"));

const LEGACY_INT_RE = /^\d{1,10}$/;

export { isObjectIdString } from "@hype/db/lib/text";

/** Mongo filter for a public id: ObjectId hex, or legacy numeric id (old links). */
export function idFilter(param: string): Record<string, unknown> | null {
	if (LEGACY_INT_RE.test(param)) {
		return { legacyId: Number(param) };
	}
	if (isObjectIdString(param)) {
		return { _id: new Types.ObjectId(param) };
	}
	return null;
}

export type ThreadDoc = ForumThread & { _id: ObjectId };
export type CategoryDoc = ForumCategory & { _id: ObjectId };

export async function findThread(
	param: string,
	options: { session?: ClientSession | null; includeDeleted?: boolean } = {}
): Promise<ThreadDoc> {
	const filter = idFilter(param);
	if (!filter) {
		throw threadNotFound();
	}
	const thread = await ForumThreadModel.findOne(
		options.includeDeleted ? filter : { ...filter, deleted: 0 }
	)
		.session(options.session ?? null)
		.lean<ThreadDoc>();
	if (!thread) {
		throw threadNotFound();
	}
	return thread;
}

/* ------------------------------- categories ------------------------------- */

export const toCategoryDto = (c: CategoryDoc): CategoryDto => ({
	color: c.color ?? "",
	description: c.description || "No description.",
	icon: c.icon ?? "",
	id: String(c._id),
	legacyId: typeof c.legacyId === "number" ? c.legacyId : null,
	name: c.name,
	priority: c.priority ?? 0,
});

export async function listCategories(): Promise<CategoryDto[]> {
	const docs = await ForumCategoryModel.find()
		.sort({ priority: 1, name: 1 })
		.lean<CategoryDoc[]>();
	return docs.map(toCategoryDto);
}

/** Category by ObjectId or legacy numeric id. */
export async function findCategory(param: string): Promise<CategoryDoc> {
	const filter = idFilter(param);
	const category = filter
		? await ForumCategoryModel.findOne(filter).lean<CategoryDoc>()
		: null;
	if (!category) {
		throw new ForumError(404, "CATEGORY_NOT_FOUND", "Unknown category.");
	}
	return category;
}

/** Validate category ids (unique, ≤ max, all existing) → ObjectIds. */
export async function resolveTagIds(
	ids: string[],
	max: number
): Promise<ObjectId[]> {
	const unique = [...new Set(ids)];
	if (unique.length > max) {
		throw new ForumError(400, "TOO_MANY_TAGS", `At most ${max} tags.`);
	}
	if (unique.length === 0) {
		return [];
	}
	if (!unique.every(isObjectIdString)) {
		throw new ForumError(400, "INVALID_TAG", "Unknown tag.");
	}
	const objectIds = unique.map((id) => new Types.ObjectId(id));
	const found = await ForumCategoryModel.countDocuments({
		_id: { $in: objectIds },
	});
	if (found !== objectIds.length) {
		throw new ForumError(400, "INVALID_TAG", "Unknown tag.");
	}
	return objectIds;
}

/* ------------------------------ thread cards ------------------------------ */

export async function toListItems(
	threads: ThreadDoc[]
): Promise<ThreadListItem[]> {
	if (threads.length === 0) {
		return [];
	}
	const tagIds = new Set(threads.flatMap((t) => (t.tagIds ?? []).map(String)));
	const isLegacy = (t: ThreadDoc) => typeof t.legacyId === "number";
	const messages = threads.map((t) => t.message ?? "");
	const [authors, categories, context, awards] = await Promise.all([
		loadAuthors(threads.map((t) => t.authorId)),
		tagIds.size > 0
			? ForumCategoryModel.find({
					_id: { $in: [...tagIds].map((id) => new Types.ObjectId(id)) },
				}).lean<CategoryDoc[]>()
			: Promise.resolve([] as CategoryDoc[]),
		buildRenderContext(
			messages,
			threads.filter(isLegacy).map((t) => t.message ?? "")
		),
		loadAwardCounts(threads.map((t) => t._id)),
	]);
	const byId = new Map(categories.map((c) => [String(c._id), c]));
	return threads.map((t) => ({
		archived: Boolean(t.archivedAt),
		author: authorOf(authors, t.authorId),
		awards: awards.get(String(t._id)),
		comments: t.commentCount ?? 0,
		createdAt: new Date(t.createdAt).toISOString(),
		excerpt: forumExcerpt(t.message ?? "", 300, context, {
			legacy: isLegacy(t),
		}),
		hasPoll: Boolean(t.pollId),
		id: String(t._id),
		lastActivityAt: new Date(t.lastActivityAt ?? t.createdAt).toISOString(),
		legacyId: typeof t.legacyId === "number" ? t.legacyId : null,
		locked: Boolean(t.locked),
		pinned: Boolean(t.pinned),
		reactions: t.allowReactions === false ? 0 : (t.reactionCount ?? 0),
		solved: Boolean(t.answerId),
		tags: (t.tagIds ?? [])
			.map((id) => byId.get(String(id)))
			.filter((c): c is CategoryDoc => Boolean(c))
			.sort((a, b) => b.name.localeCompare(a.name))
			.map((c) => ({ color: c.color ?? "", id: String(c._id), name: c.name })),
		title: t.title,
		views: t.viewCount ?? 0,
	}));
}
