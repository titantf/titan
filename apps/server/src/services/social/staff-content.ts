// Staff console list of what players wrote in the activity feed: posts, their
// comments and guestbook posts (kind "wall", #1552), across all players,
// removed ones too.

import {
	type StaffContentKind,
	type StaffContentPage,
	type StaffContentRow,
	type StaffContentSort,
	type StaffPersonRef,
	staffContentSorts,
} from "@hype/contracts/staff-content";
import {
	GuestbookPostModel,
	type mongoose,
	type PostKind,
	PostModel,
	ReplyModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { createdIsoOf, isoOrNull } from "@hype/db/lib/created-at";
import { pageResult } from "@hype/db/lib/pagination";

import { phraseSearch } from "../core/text-search";
import {
	createdBounds,
	deletedFilter,
	invalidSort,
	loadPeople,
	messageSearch,
	type People,
	removalFields,
	resolveAuthorFilter,
	STAFF_QUERY_MAX_MS,
	type StaffModerator,
	type StateFilter,
	toAuthor,
	toPerson,
} from "../staff-content/shared";
import { contentText } from "./content-text";
import { describeSystemPost } from "./system-posts";

type ObjectIdT = mongoose.Types.ObjectId;
type Filter = Record<string, unknown>;

/** The fields the staff rows read, whichever of the three kinds. */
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
	/** The player whose guestbook the post is in (#1552). */
	guestbookOfId?: ObjectIdT | null;
	homePinnedAt?: Date | null;
	/** A reply: the comment or reply it answers (#1416). */
	inReplyToId?: ObjectIdT | null;
	kind?: PostKind;
	/** Set on rows imported from the legacy site (raw text until fixed). */
	legacyCommentId?: unknown;
	legacyId?: number | string | null;
	legacyTextFixedAt?: Date | null;
	legacyWallId?: unknown;
	likeCount?: number;
	message?: string;
	payload?: unknown;
	postId?: ObjectIdT;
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

/**
 * One reader per kind, so the list code below does not care which model it
 * is. Staff see guild-only posts too (WITH_GUILD_ONLY): they remove them.
 */
const SOURCES: Record<StaffContentKind, Source> = {
	comment: {
		count: (filter) =>
			ReplyModel.countDocuments(filter).maxTimeMS(STAFF_QUERY_MAX_MS).exec(),
		find: (filter, slice) =>
			ReplyModel.find(filter)
				.sort(slice.sort)
				.skip(slice.skip)
				.limit(slice.limit)
				.maxTimeMS(STAFF_QUERY_MAX_MS)
				.lean<StaffContentDoc[]>()
				.exec(),
		one: (id) => ReplyModel.findById(id).lean<StaffContentDoc>().exec(),
	},
	post: {
		count: (filter) =>
			PostModel.countDocuments(filter)
				.setOptions(WITH_GUILD_ONLY)
				.maxTimeMS(STAFF_QUERY_MAX_MS)
				.exec(),
		find: (filter, slice) =>
			PostModel.find(filter, null, WITH_GUILD_ONLY)
				.sort(slice.sort)
				.skip(slice.skip)
				.limit(slice.limit)
				.maxTimeMS(STAFF_QUERY_MAX_MS)
				.lean<StaffContentDoc[]>()
				.exec(),
		one: (id) =>
			PostModel.findById(id, null, WITH_GUILD_ONLY)
				.lean<StaffContentDoc>()
				.exec(),
	},
	wall: {
		count: (filter) =>
			GuestbookPostModel.countDocuments(filter)
				.maxTimeMS(STAFF_QUERY_MAX_MS)
				.exec(),
		find: (filter, slice) =>
			GuestbookPostModel.find(filter)
				.sort(slice.sort)
				.skip(slice.skip)
				.limit(slice.limit)
				.maxTimeMS(STAFF_QUERY_MAX_MS)
				.lean<StaffContentDoc[]>()
				.exec(),
		one: (id) => GuestbookPostModel.findById(id).lean<StaffContentDoc>().exec(),
	},
};

/** Any-state lookup of one piece of content (null when it does not exist). */
export const findStaffContent = (kind: StaffContentKind, id: string) =>
	SOURCES[kind].one(id);

/* ---------------------------------- rows ---------------------------------- */

/** Authors of the parent posts of a page of comments, keyed by post id. */
async function parentAuthors(docs: StaffContentDoc[]) {
	const postIds = [...new Set(docs.map((d) => String(d.postId)))];
	const posts = await PostModel.find({ _id: { $in: postIds } }, "authorId", {
		...WITH_GUILD_ONLY,
		...WITH_GUESTBOOK,
	}).lean<{ _id: ObjectIdT; authorId?: ObjectIdT | null }[]>();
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
		const owner = people.get(String(doc.guestbookOfId))?.steamId;
		href = owner ? `/u/${owner}?tab=comments` : "/profiles";
	}
	return {
		...removalFields(doc, people, actor),
		author,
		commentCount: kind === "comment" ? 0 : (doc.commentCount ?? 0),
		createdAt: createdIsoOf(doc),
		editedAt: isoOrNull(doc.editedAt),
		href,
		id,
		kind,
		likeCount: doc.likeCount ?? 0,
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
		return kind === "wall" ? (doc.guestbookOfId ?? null) : null;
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
	/** Written on or after this date in `timezone` (YYYY-MM-DD). */
	from?: string;
	kind: StaffContentKind;
	limit: number;
	page: number;
	q?: string;
	sort: StaffContentSort;
	state: StateFilter;
	/** Zone of the two dates; UTC without one. */
	timezone?: string;
	/** Written on or before this date in `timezone` (YYYY-MM-DD). */
	to?: string;
}

const EMPTY_COUNTS = { removed: 0, visible: 0 };

/** What the list shows, without its page, order and state. */
type MatchQuery = Pick<
	StaffContentQuery,
	"author" | "from" | "kind" | "q" | "timezone" | "to"
>;

interface ContentMatch {
	base: Filter;
	filterAuthor: StaffPersonRef | null;
	searchWindowDays: number | null;
}

/** The filter of a search, author and dates; null when nobody is the author. */
async function contentMatch(query: MatchQuery): Promise<ContentMatch | null> {
	const { kind } = query;
	const bounds = createdBounds(query.from, query.to, query.timezone);
	const base: Filter = {};
	let filterAuthor: StaffPersonRef | null = null;
	if (query.author) {
		const author = await resolveAuthorFilter(query.author);
		if (!author) {
			return null;
		}
		base.authorId = author.id;
		filterAuthor = author.person;
	}
	const term = query.q?.trim();
	if (term && kind === "post") {
		// Posts: text index for the words, plain bounds for the dates.
		base.$text = phraseSearch(term.slice(0, 100));
		Object.assign(base, messageSearch(undefined, true, bounds).filter);
		return { base, filterAuthor, searchWindowDays: null };
	}
	const search = messageSearch(term, Boolean(base.authorId), bounds);
	Object.assign(base, search.filter);
	return { base, filterAuthor, searchWindowDays: search.windowDays };
}

/** Ids of the rows a list filter matches, newest first, at most `limit` (#1214). */
export async function matchingContentIds(
	query: MatchQuery & { state: StateFilter },
	limit: number
): Promise<string[]> {
	const match = await contentMatch(query);
	if (!match) {
		return [];
	}
	const docs = await SOURCES[query.kind].find(
		{ ...match.base, ...deletedFilter(query.state) },
		{ limit, skip: 0, sort: SORTS.newest }
	);
	return docs.map((doc) => String(doc._id));
}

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
	const match = await contentMatch(query);
	if (!match) {
		return {
			...pageResult([], 0, { limit, page }),
			counts: EMPTY_COUNTS,
			filterAuthor: null,
			searchWindowDays: null,
		};
	}
	const { base, filterAuthor, searchWindowDays } = match;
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
