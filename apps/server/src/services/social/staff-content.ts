// Staff console list of what players wrote in the activity feed: posts, their
// comments and profile wall comments, across all players, removed ones too.
import type {
	StaffContentKind,
	StaffContentPage,
	StaffContentRow,
	StaffContentSort,
	StaffPersonRef,
} from "@hype/contracts/staff-content";
import { staffContentSorts } from "@hype/contracts/staff-content";
import type { mongoose, PostKind } from "@hype/db";
import { CommentModel, PostModel, ProfileCommentModel } from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";

import { phraseSearch } from "../core/text-search";
import type {
	People,
	StaffModerator,
	StateFilter,
} from "../staff-content/shared";
import {
	createdBounds,
	deletedFilter,
	invalidSort,
	iso,
	loadPeople,
	messageSearch,
	removalFields,
	resolveAuthorFilter,
	STAFF_QUERY_MAX_MS,
	toAuthor,
	toPerson,
} from "../staff-content/shared";
import { contentText } from "./content-text";
import { describeSystemPost } from "./system-posts";

type ObjectIdT = mongoose.Types.ObjectId;
type Filter = Record<string, unknown>;

/** The fields the staff rows read, whichever of the three collections. */
export interface StaffContentDoc {
	_id: ObjectIdT;
	authorId?: ObjectIdT | null;
	authorSteamId?: string | null;
	commentCount?: number;
	createdAt: Date;
	deleted?: number;
	deletedAt?: Date | null;
	deletedById?: ObjectIdT | null;
	deletedReason?: string | null;
	editedAt?: Date | null;
	kind?: PostKind;
	/** Set on rows imported from the legacy site (raw text until fixed). */
	legacyId?: number | string | null;
	legacyTextFixedAt?: Date | null;
	likeCount?: number;
	message?: string;
	payload?: unknown;
	postId?: ObjectIdT;
	targetId?: ObjectIdT;
	targetSteamId?: string;
}

type SortSpec = Record<string, 1 | -1>;

/** The orders of the list (`STAFF_CONTENT_SORTS`), each served by an index of the models. */
const SORTS: Record<StaffContentSort, SortSpec> = {
	comments: { commentCount: -1, _id: -1 },
	liked: { likeCount: -1, _id: -1 },
	newest: { createdAt: -1, _id: -1 },
	oldest: { createdAt: 1, _id: 1 },
	removed: { deletedAt: -1, _id: -1 },
};

interface Slice {
	limit: number;
	skip: number;
	sort: SortSpec;
}

interface Source {
	count: (filter: Filter) => Promise<number>;
	find: (filter: Filter, slice: Slice) => Promise<StaffContentDoc[]>;
	one: (id: string) => Promise<StaffContentDoc | null>;
}

/** One reader per kind, so the list code below does not care which model it is. */
const SOURCES: Record<StaffContentKind, Source> = {
	comment: {
		count: (filter) =>
			CommentModel.countDocuments(filter).maxTimeMS(STAFF_QUERY_MAX_MS).exec(),
		find: (filter, slice) =>
			CommentModel.find(filter)
				.sort(slice.sort)
				.skip(slice.skip)
				.limit(slice.limit)
				.maxTimeMS(STAFF_QUERY_MAX_MS)
				.lean<StaffContentDoc[]>()
				.exec(),
		one: (id) => CommentModel.findById(id).lean<StaffContentDoc>().exec(),
	},
	post: {
		count: (filter) =>
			PostModel.countDocuments(filter).maxTimeMS(STAFF_QUERY_MAX_MS).exec(),
		find: (filter, slice) =>
			PostModel.find(filter)
				.sort(slice.sort)
				.skip(slice.skip)
				.limit(slice.limit)
				.maxTimeMS(STAFF_QUERY_MAX_MS)
				.lean<StaffContentDoc[]>()
				.exec(),
		one: (id) => PostModel.findById(id).lean<StaffContentDoc>().exec(),
	},
	wall: {
		count: (filter) =>
			ProfileCommentModel.countDocuments(filter)
				.maxTimeMS(STAFF_QUERY_MAX_MS)
				.exec(),
		find: (filter, slice) =>
			ProfileCommentModel.find(filter)
				.sort(slice.sort)
				.skip(slice.skip)
				.limit(slice.limit)
				.maxTimeMS(STAFF_QUERY_MAX_MS)
				.lean<StaffContentDoc[]>()
				.exec(),
		one: (id) =>
			ProfileCommentModel.findById(id).lean<StaffContentDoc>().exec(),
	},
};

/** Any-state lookup of one piece of content (null when it does not exist). */
export const findStaffContent = (kind: StaffContentKind, id: string) =>
	SOURCES[kind].one(id);

/* ---------------------------------- rows ---------------------------------- */

/** Authors of the parent posts of a page of comments, keyed by post id. */
async function parentAuthors(docs: StaffContentDoc[]) {
	const postIds = [...new Set(docs.map((d) => String(d.postId)))];
	const posts = await PostModel.find({ _id: { $in: postIds } })
		.select("authorId")
		.lean<{ _id: ObjectIdT; authorId?: ObjectIdT | null }[]>();
	return new Map(posts.map((p) => [String(p._id), p.authorId ?? null]));
}

/** What a system post says, as one plain line ("A new daily raid started: …"). */
function systemText(doc: StaffContentDoc, authorName: string | undefined) {
	const described = describeSystemPost(doc.kind ?? "user", doc.payload, {
		actorName: authorName,
		postId: String(doc._id),
	});
	if (!described) {
		return doc.message ?? "";
	}
	return [described.title, described.subtitle].filter(Boolean).join(": ");
}

function toRow(
	kind: StaffContentKind,
	doc: StaffContentDoc,
	{ actor, people }: { actor: StaffModerator; people: People },
	targetId: ObjectIdT | null
): StaffContentRow {
	const id = String(doc._id);
	const system = kind === "post" && (doc.kind ?? "user") !== "user";
	const author = doc.authorId ? toAuthor(people, doc.authorId) : null;
	let href = `/activity/${id}`;
	if (kind === "comment") {
		href = `/activity/${String(doc.postId)}`;
	} else if (kind === "wall") {
		const owner =
			doc.targetSteamId || people.get(String(doc.targetId))?.steamId || "";
		href = owner ? `/u/${owner}?tab=comments` : "/profiles";
	}
	return {
		...removalFields(doc, people, actor),
		author,
		commentCount: kind === "post" ? (doc.commentCount ?? 0) : 0,
		createdAt: doc.createdAt.toISOString(),
		editedAt: iso(doc.editedAt),
		href,
		id,
		kind,
		likeCount: kind === "wall" ? 0 : (doc.likeCount ?? 0),
		message: system ? systemText(doc, author?.name) : contentText(doc),
		system,
		target: toPerson(people, targetId),
	};
}

/**
 * Explicit rows for a page of documents of one kind (batched lookups).
 * `actor` is the viewer: each row says what they may do with it.
 */
export async function toStaffContentRows(
	kind: StaffContentKind,
	docs: StaffContentDoc[],
	actor: StaffModerator
): Promise<StaffContentRow[]> {
	if (docs.length === 0) {
		return [];
	}
	const parents: Map<string, ObjectIdT | null> =
		kind === "comment" ? await parentAuthors(docs) : new Map();
	const targetOf = (doc: StaffContentDoc): ObjectIdT | null => {
		if (kind === "comment") {
			return parents.get(String(doc.postId)) ?? null;
		}
		return kind === "wall" ? (doc.targetId ?? null) : null;
	};
	const people = await loadPeople(
		docs.flatMap((d) => [d.authorId, d.deletedById, targetOf(d)])
	);
	const ctx = { actor, people };
	return docs.map((doc) => toRow(kind, doc, ctx, targetOf(doc)));
}

/** One row in any state, or null (used after a remove or restore). */
export async function getStaffContentRow(
	kind: StaffContentKind,
	id: string,
	actor: StaffModerator
): Promise<StaffContentRow | null> {
	const doc = await findStaffContent(kind, id);
	const [row] = doc ? await toStaffContentRows(kind, [doc], actor) : [];
	return row ?? null;
}

/* ---------------------------------- list ---------------------------------- */

export interface StaffContentQuery {
	author?: string;
	/** Written on or after this UTC date (YYYY-MM-DD). */
	from?: string;
	kind: StaffContentKind;
	limit: number;
	page: number;
	q?: string;
	sort: StaffContentSort;
	state: StateFilter;
	/** Written on or before this UTC date (YYYY-MM-DD). */
	to?: string;
}

const EMPTY_COUNTS = { removed: 0, visible: 0 };

/**
 * `GET /api/social/staff/content`. Search: posts use the `social_post_search`
 * text index (phrase, whole words); comments and wall comments have no text
 * index, so they get an escaped substring match that reads one author's rows
 * (author filter) or the last SEARCH_WINDOW_DAYS days. Counts follow the
 * same kind, search, author and dates, so the state chips add up. The order
 * must be one of `staffContentSorts(kind, state)` (400 INVALID_SORT).
 */
export async function listStaffContent(
	query: StaffContentQuery,
	actor: StaffModerator
): Promise<StaffContentPage> {
	const { kind, limit, page } = query;
	if (!staffContentSorts(kind, query.state).includes(query.sort)) {
		throw invalidSort();
	}
	const bounds = createdBounds(query.from, query.to);
	const base: Filter = {};
	let searchWindowDays: number | null = null;
	let filterAuthor: StaffPersonRef | null = null;
	if (query.author) {
		const author = await resolveAuthorFilter(query.author);
		if (!author) {
			return {
				...pageResult([], 0, { limit, page }),
				counts: EMPTY_COUNTS,
				filterAuthor,
				searchWindowDays,
			};
		}
		base.authorId = author.id;
		filterAuthor = author.person;
	}
	const term = query.q?.trim();
	if (term && kind === "post") {
		// Posts: text index for the words, plain bounds for the dates.
		base.$text = phraseSearch(term.slice(0, 100));
		Object.assign(base, messageSearch(undefined, true, bounds).filter);
	} else {
		const search = messageSearch(term, Boolean(base.authorId), bounds);
		Object.assign(base, search.filter);
		searchWindowDays = search.windowDays;
	}
	const source = SOURCES[kind];
	const [visible, removed] = await Promise.all([
		source.count({ ...base, ...deletedFilter("visible") }),
		source.count({ ...base, ...deletedFilter("removed") }),
	]);
	const total = { all: visible + removed, removed, visible }[query.state];
	// "Recently removed" reads the removed-only index, which needs this exact filter.
	const stateFilter =
		query.sort === "removed"
			? { deleted: { $gt: 0 } }
			: deletedFilter(query.state);
	const docs =
		total === 0
			? []
			: await source.find(
					{ ...base, ...stateFilter },
					{ limit, skip: (page - 1) * limit, sort: SORTS[query.sort] }
				);
	const rows = await toStaffContentRows(kind, docs, actor);
	return {
		...pageResult(rows, total, { limit, page }),
		counts: { removed, visible },
		filterAuthor,
		searchWindowDays,
	};
}

/** Noun of a kind in messages and the staff log. */
export const CONTENT_NOUN: Record<StaffContentKind, string> = {
	comment: "feed comment",
	post: "feed post",
	wall: "profile comment",
};
