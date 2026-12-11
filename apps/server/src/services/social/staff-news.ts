// Staff console news manager: blog posts and patch notes as lists, and the
// publish / pin switch. The switch goes through the same service functions as
// the editors (`updateBlog` / `updatePatch`) with the stored text, so a first
// publish sets the date, creates the feed post and announces exactly as a
// full edit does. There is no delete: unpublishing takes a post down.
import type {
	StaffPostCounts,
	StaffPostFilter,
	StaffPostKind,
	StaffPostList,
	StaffPostRow,
	StaffPostSort,
	StaffPostStateInput,
	StaffPostStateResult,
} from "@hype/contracts/staff-events-news";
import { BlogPostModel, PatchModel, ProfileModel } from "@hype/db";
import type { PageParams } from "@hype/db/lib/pagination";
import { pageResult } from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { updateBlog } from "./blog";
import { validId } from "./content-common";
import { socialNotFound } from "./errors";
import { updatePatch } from "./patches";

interface PostDoc {
	_id: unknown;
	announcedAt?: Date | null;
	authorId?: unknown;
	banner?: string | null;
	/** Patch notes: the linked blog post. */
	blogId?: unknown;
	content?: string | null;
	feedPostId?: unknown;
	/** Patch notes only. */
	number?: string;
	/** Blog posts: the linked patch. */
	patchId?: unknown;
	pinned?: boolean | null;
	publishedAt?: Date | null;
	title?: string | null;
	updatedAt?: Date | null;
	viewCount?: number | null;
	visible?: boolean | null;
}

const LIST_FIELDS =
	"title number pinned visible publishedAt updatedAt viewCount authorId feedPostId announcedAt";

/** Both collections have the fields the list reads; typed as the blog model. */
const modelOf = (kind: StaffPostKind) =>
	(kind === "blog"
		? BlogPostModel
		: PatchModel) as unknown as typeof BlogPostModel;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

async function authorNames(docs: PostDoc[]): Promise<Map<string, string>> {
	const ids = [
		...new Set(docs.filter((d) => d.authorId).map((d) => String(d.authorId))),
	];
	if (ids.length === 0) {
		return new Map();
	}
	const profiles = await ProfileModel.find({ userId: { $in: ids } })
		.select("userId name")
		.lean<{ name?: string; userId: unknown }[]>();
	return new Map(profiles.map((p) => [String(p.userId), p.name ?? ""]));
}

function toRow(
	kind: StaffPostKind,
	doc: PostDoc,
	names: Map<string, string>
): StaffPostRow {
	const id = String(doc._id);
	const authorId = doc.authorId ? String(doc.authorId) : null;
	const name = authorId ? names.get(authorId) : undefined;
	return {
		announced: Boolean(doc.announcedAt),
		// An author whose profile is gone is left out instead of shown as an id.
		author: authorId && name ? { id: authorId, name } : null,
		href:
			kind === "blog"
				? `/blog/${id}`
				: `/patches/${encodeURIComponent(doc.number ?? "")}`,
		id,
		...(kind === "patches" ? { number: doc.number ?? "" } : {}),
		pinned: Boolean(doc.pinned),
		publishedAt: iso(doc.publishedAt),
		publishedBefore: Boolean(doc.feedPostId),
		state: doc.visible ? "published" : "draft",
		title: doc.title ?? "",
		updatedAt: iso(doc.updatedAt),
		viewCount: doc.viewCount ?? 0,
	};
}

const STATE_FILTER: Record<StaffPostFilter, Record<string, unknown>> = {
	all: {},
	draft: { visible: { $ne: true } },
	published: { visible: true },
};

interface Order {
	by: [string, 1 | -1][];
	/** Must equal the collation of the index that serves the order. */
	collation?: { locale: string; numericOrdering?: boolean; strength?: number };
}

/**
 * The orders; each has an index in packages/db/src/models/social.ts. Title
 * ignores case; version compares the numbers in "2.10" as numbers.
 */
const ORDER: Record<StaffPostSort, Order> = {
	newest: {
		by: [
			["publishedAt", -1],
			["_id", -1],
		],
	},
	oldest: {
		by: [
			["publishedAt", 1],
			["_id", 1],
		],
	},
	title: {
		by: [
			["title", 1],
			["_id", 1],
		],
		collation: { locale: "en", strength: 2 },
	},
	version: {
		by: [
			["number", -1],
			["_id", -1],
		],
		collation: { locale: "en", numericOrdering: true },
	},
	views: {
		by: [
			["viewCount", -1],
			["_id", -1],
		],
	},
};

export interface StaffPostQuery {
	/** Only pinned posts. */
	pinned?: boolean;
	/** Title search (patch notes: title or number); literal, case-insensitive. */
	q?: string;
	/** `version` is for patch notes (blog posts have no number). */
	sort?: StaffPostSort;
	state: StaffPostFilter;
}

/** GET /api/social/staff/blog and /patches: one page, with counts per state. */
export async function listStaffPosts(
	kind: StaffPostKind,
	{ pinned, q, sort = "newest", state }: StaffPostQuery,
	page: PageParams
): Promise<StaffPostList> {
	const model = modelOf(kind);
	const text = q ? { $options: "i", $regex: escapeRegex(q) } : null;
	let search: Record<string, unknown> = pinned ? { pinned: true } : {};
	if (text) {
		// Patch notes are often known by their number alone (the title is optional).
		search =
			kind === "blog"
				? { ...search, title: text }
				: { ...search, $or: [{ title: text }, { number: text }] };
	}
	const order = ORDER[sort];
	const count = (which: StaffPostFilter) =>
		model.countDocuments({ ...search, ...STATE_FILTER[which] });
	const find = model
		.find({ ...search, ...STATE_FILTER[state] })
		.sort(order.by)
		.skip(page.skip)
		.limit(page.limit)
		.select(LIST_FIELDS);
	const [docs, all, draft, published] = await Promise.all([
		(order.collation ? find.collation(order.collation) : find).lean<
			PostDoc[]
		>(),
		count("all"),
		count("draft"),
		count("published"),
	]);
	const counts: StaffPostCounts = { all, draft, published };
	const names = await authorNames(docs);
	return {
		...pageResult(
			docs.map((d) => toRow(kind, d, names)),
			counts[state],
			page
		),
		counts,
	};
}

const stateName = (doc: PostDoc) => (doc.visible ? "published" : "draft");
const yesNo = (value: unknown) => (value ? "yes" : "no");

/** `draft -> published; pinned: no -> yes` for the staff log. */
function describeChange(before: PostDoc, after: PostDoc): string {
	const parts: string[] = [];
	if (Boolean(before.visible) !== Boolean(after.visible)) {
		parts.push(`${stateName(before)} -> ${stateName(after)}`);
	}
	if (Boolean(before.pinned) !== Boolean(after.pinned)) {
		parts.push(`pinned: ${yesNo(before.pinned)} -> ${yesNo(after.pinned)}`);
	}
	return parts.length > 0 ? parts.join("; ") : "nothing changed";
}

async function finish(
	kind: StaffPostKind,
	actor: StaffActor,
	what: string,
	before: PostDoc,
	after: PostDoc
): Promise<StaffPostStateResult> {
	const firstPublish = !before.feedPostId && Boolean(after.feedPostId);
	await logStaffAction(
		actor,
		`set ${what} (${describeChange(before, after)})${firstPublish ? ", first publish: posted to the feed" : ""}`
	);
	return {
		firstPublish,
		item: toRow(kind, after, await authorNames([after])),
	};
}

/** PATCH /api/social/staff/blog/:id/state { visible?, pinned? } (admin). */
export async function setBlogState(
	actor: StaffActor,
	id: string,
	input: StaffPostStateInput
): Promise<StaffPostStateResult> {
	const before = validId(id)
		? await BlogPostModel.findById(id).lean<PostDoc>()
		: null;
	if (!before) {
		throw socialNotFound("Blog post not found");
	}
	// A link to a patch that no longer exists is dropped, as the editor would.
	const patch = before.patchId
		? await PatchModel.findById(before.patchId)
				.select("number")
				.lean<{ number: string }>()
		: null;
	await updateBlog(id, {
		banner: before.banner ?? "",
		content: before.content ?? "",
		patchNumber: patch?.number ?? null,
		pinned: input.pinned ?? Boolean(before.pinned),
		title: before.title ?? "",
		visible: input.visible ?? Boolean(before.visible),
	});
	const after = await BlogPostModel.findById(id).lean<PostDoc>();
	if (!after) {
		throw socialNotFound("Blog post not found");
	}
	return finish(
		"blog",
		actor,
		`blog post "${after.title ?? ""}" (${id})`,
		before,
		after
	);
}

/** PATCH /api/social/staff/patches/:number/state { visible?, pinned? } (admin). */
export async function setPatchState(
	actor: StaffActor,
	number: string,
	input: StaffPostStateInput
): Promise<StaffPostStateResult> {
	const before = await PatchModel.findOne({ number }).lean<PostDoc>();
	if (!before) {
		throw socialNotFound("Patch not found");
	}
	const blog = before.blogId
		? await BlogPostModel.exists({ _id: before.blogId })
		: null;
	await updatePatch(number, {
		banner: before.banner ?? "",
		blogId: blog ? String(blog._id) : null,
		content: before.content ?? "",
		number,
		pinned: input.pinned ?? Boolean(before.pinned),
		title: before.title ?? "",
		visible: input.visible ?? Boolean(before.visible),
	});
	const after = await PatchModel.findById(before._id).lean<PostDoc>();
	if (!after) {
		throw socialNotFound("Patch not found");
	}
	return finish(
		"patches",
		actor,
		`patch note ${number} "${after.title ?? ""}" (${String(after._id)})`,
		before,
		after
	);
}
