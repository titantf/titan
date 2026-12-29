// Pages of the ranked feeds. Likes and comments move a post while someone
// scrolls, so the first page stores its order (FeedRanking) and the cursor
// walks along it: no post comes twice or is skipped. What a page shows is
// checked when it is read, so a removed post, a newly muted bot or a guild
// left meanwhile drops out.
import {
	type FeedChoice,
	feedChoiceKey,
	NO_FILTER,
} from "@hype/contracts/feed-kinds";
import type { FeedScope } from "@hype/contracts/news";
import { FeedRankingModel, mongoose, PostModel } from "@hype/db";
import {
	decodeCursor,
	encodeCursor,
	InvalidCursorError,
} from "@hype/db/lib/pagination";

import { type FeedFilter, feedFilter } from "./feed-filter";
import { rankForYou, rankTrending } from "./feed-ranking";
import {
	amongIds,
	readableOriginals,
	resolveReposts,
	serializeRows,
} from "./feed-reposts";
import { POST_FIELDS, type PostLean } from "./post-fields";
import type { FeedPost } from "./posts";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;
type RankedScope = Extract<FeedScope, "foryou" | "trending">;

/** How long a visit can keep scrolling the order it started with. */
const KEEP_MS = 24 * 3_600_000;
/** Everyone who opens Trending within this time gets the same order. */
const TRENDING_FRESH_MS = 2 * 60_000;

interface Ranking {
	id: ObjectIdT;
	postIds: ObjectIdT[];
}

/** Which order it is: its feed, the filter it was read with and whose it is. */
interface RankingOf {
	/** `feedChoiceKey`; null: nothing filtered. */
	filter: string | null;
	scope: RankedScope;
	/** Left out for the Trending everyone shares. */
	userId?: ObjectIdT;
}

interface RankedPage {
	items: FeedPost[];
	nextCursor: string | null;
	threads: never[];
}

const END: RankedPage = { items: [], nextCursor: null, threads: [] };

export const isRanked = (scope: FeedScope | undefined): scope is RankedScope =>
	scope === "foryou" || scope === "trending";

/** Keeps an order for its next pages. */
async function store(order: RankingOf, postIds: ObjectIdT[]): Promise<Ranking> {
	const id = new ObjectId();
	await FeedRankingModel.create({
		_id: id,
		expiresAt: new Date(Date.now() + KEEP_MS),
		postIds,
		...order,
	});
	return { id, postIds };
}

async function trending(
	order: RankingOf,
	choice: FeedChoice,
	viewer: Viewer | null
): Promise<Ranking> {
	const recent = await FeedRankingModel.findOne({
		createdAt: { $gt: new Date(Date.now() - TRENDING_FRESH_MS) },
		filter: order.filter,
		scope: "trending",
		userId: order.userId ?? null,
	})
		.sort({ createdAt: -1 })
		.lean<{ _id: ObjectIdT; postIds: ObjectIdT[] } | null>();
	return recent
		? { id: recent._id, postIds: recent.postIds }
		: store(order, await rankTrending(choice, viewer));
}

/**
 * The stored order a cursor continues and how far it got; null: it expired.
 * It may have been read with another filter: who hides one more kind goes on
 * down the same order, and the page leaves out what the filter does now.
 */
async function resume(
	cursor: string,
	{ scope, userId }: Omit<RankingOf, "filter">
): Promise<{ from: number; ranking: Ranking } | null> {
	const at = decodeCursor(cursor);
	if (!(at && Number.isInteger(at.value) && Number(at.value) >= 0)) {
		throw new InvalidCursorError();
	}
	const doc = await FeedRankingModel.findOne({
		_id: new ObjectId(at.id),
		scope,
		// Nobody pages through somebody else's For You.
		userId: userId ?? null,
	}).lean<{ _id: ObjectIdT; postIds: ObjectIdT[] } | null>();
	return doc
		? {
				from: Number(at.value),
				ranking: { id: doc._id, postIds: doc.postIds },
			}
		: null;
}

/** A post of the page and its place in the stored order. */
interface Placed {
	at: number;
	doc: PostLean;
}

/**
 * The next `wanted` posts of the order, from place `from` on, that the reader
 * may see now. The first ids nearly always fill the page; when a filter hides
 * many of them, each round takes twice as many as the one before.
 */
async function nextShown(
	{ postIds }: Ranking,
	from: number,
	wanted: number,
	visible: FeedFilter
): Promise<Placed[]> {
	const shown: Placed[] = [];
	let start = from;
	let size = wanted;
	while (shown.length < wanted && start < postIds.length) {
		const ids = postIds.slice(start, start + size);
		// biome-ignore lint/performance/noAwaitInLoops: more ids are read only when these did not fill the page
		const docs = await PostModel.find(
			amongIds(visible, ids),
			POST_FIELDS,
			visible.options
		).lean<PostLean[]>();
		// A repost has a place on the page only with the post behind it.
		const behind = await readableOriginals(
			visible.originals,
			docs.flatMap((doc) => doc.repostOfId ?? [])
		);
		const byId = new Map(
			docs
				.filter((doc) => !doc.repostOfId || behind.has(String(doc.repostOfId)))
				.map((doc) => [String(doc._id), doc])
		);
		for (const [i, id] of ids.entries()) {
			const doc = byId.get(String(id));
			if (doc) {
				shown.push({ at: start + i, doc });
			}
		}
		start += ids.length;
		size *= 2;
	}
	return shown.slice(0, wanted);
}

/** One page of Trending or For You. Signed out, For You is Trending. */
export async function listRankedFeed(
	q: {
		choice?: FeedChoice;
		cursor?: string;
		limit: number;
		scope: RankedScope;
	},
	viewer: Viewer | null
): Promise<RankedPage> {
	const forYou = q.scope === "foryou" && viewer ? viewer : null;
	const scope = forYou ? "foryou" : "trending";
	const choice = q.choice ?? NO_FILTER;
	// Trending of whom you follow, or of your guild, is yours alone.
	const own = forYou ?? (choice.from === "everyone" ? null : viewer);
	const order: RankingOf = {
		filter: feedChoiceKey(choice) || null,
		scope,
		userId: own ? new ObjectId(own.id) : undefined,
	};
	let from = 0;
	let ranking: Ranking;
	if (q.cursor) {
		const at = await resume(q.cursor, order);
		if (!at) {
			return END;
		}
		({ from, ranking } = at);
	} else {
		ranking = forYou
			? await store(order, await rankForYou(forYou, choice))
			: await trending(order, choice, own);
	}
	const visible = await feedFilter({ choice, scope }, viewer);
	const page = await nextShown(ranking, from, q.limit + 1, visible);
	const rest = page.length > q.limit ? page.pop() : undefined;
	const rows = await resolveReposts(
		page.map((entry) => entry.doc),
		visible.originals
	);
	return {
		items: await serializeRows(rows, viewer),
		nextCursor: rest ? encodeCursor(rest.at, ranking.id) : null,
		threads: [],
	};
}
