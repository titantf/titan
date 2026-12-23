// Read side of workshop collections: the public list, the "Featured" row,
// the caller's own collections, the detail page and "In N collections".

import type {
	CollectionCard,
	CollectionDetail,
	CollectionItem,
	CollectionList,
	CollectionSort,
	CollectionVisibility,
	FeaturedCollections,
	MyCollections,
	SubmissionCollections,
} from "@hype/contracts/workshop-social";
import {
	mongoose,
	ProfileModel,
	WorkshopCollectionModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { pageResult } from "@hype/db/lib/pagination";

import { shownRole } from "../../lib/staff-buttons";
import { renderContentMarkdown } from "../core/format";
import { phraseSearch, SEARCH_MAX_TIME_MS } from "../core/text-search";
import {
	type Actor,
	type AuthorView,
	authorOf,
	inSearchSlot,
	isModerator,
	loadAuthors,
	notFoundError,
	type ObjectId,
	toObjectId,
	WorkshopError,
} from "./common";
import {
	isHiddenInCollections,
	WORKSHOP_COLLECTIONS_MAX,
	WORKSHOP_COLLECTIONS_PAGE_SIZE,
	WORKSHOP_FEATURED_COLLECTIONS_MAX,
} from "./social-rules";
import {
	favouritesAmong,
	type SubmissionDoc,
	submissionCards,
} from "./submission-cards";

/** A lean `WorkshopCollection` document. */
export interface CollectionDoc {
	_id: ObjectId;
	cover?: string | null;
	createdAt: Date;
	deleted?: boolean | null;
	description?: string | null;
	favouriteCount?: number | null;
	featured?: boolean | null;
	itemCount?: number | null;
	items: { addedAt: Date; submissionId: ObjectId }[];
	score?: number | null;
	title: string;
	updatedAt?: Date | null;
	userId: ObjectId;
	visibility?: CollectionVisibility | null;
}

/** Thumbnails in a card's mosaic, and how many leading items are looked at. */
const MOSAIC = 4;
const MOSAIC_SCAN = 12;
/** Collections named under "In N collections". */
const TOP_COLLECTIONS = 3;

const SORTS: Record<CollectionSort, string> = {
	favourites: "-favouriteCount -_id",
	new: "-createdAt -_id",
	top: "-score -_id",
};

const PUBLIC = { deleted: false, visibility: "public" } as const;

/** A collection that exists and was not deleted (unlisted ones included). */
export async function findCollection(id: string): Promise<CollectionDoc> {
	if (!mongoose.Types.ObjectId.isValid(id)) {
		throw notFoundError("Collection");
	}
	const doc = await WorkshopCollectionModel.findById(id).lean<CollectionDoc>();
	if (!doc || doc.deleted) {
		throw notFoundError("Collection");
	}
	return doc;
}

type Thumbs = Map<string, string>;

/** Thumbnails of submissions visitors still get, by submission id. */
function thumbsOf(
	subs: readonly Pick<
		SubmissionDoc,
		"_id" | "deleted" | "result" | "thumbnail"
	>[]
): Thumbs {
	const thumbs: Thumbs = new Map();
	for (const sub of subs) {
		if (sub.thumbnail && !isHiddenInCollections(sub)) {
			thumbs.set(String(sub._id), sub.thumbnail);
		}
	}
	return thumbs;
}

function toCard(
	doc: CollectionDoc,
	authors: Map<string, AuthorView>,
	favourites: Set<string>,
	thumbs: Thumbs
): CollectionCard {
	const thumbnails = doc.items
		.slice(0, MOSAIC_SCAN)
		.flatMap((item) => {
			const thumb = thumbs.get(String(item.submissionId));
			return thumb ? [thumb] : [];
		})
		.slice(0, MOSAIC);
	return {
		author: authorOf(authors, doc.userId),
		cover: doc.cover || thumbnails[0] || "",
		createdAt: createdIsoOf(doc),
		favouriteCount: Math.max(0, doc.favouriteCount ?? 0),
		featured: Boolean(doc.featured),
		id: String(doc._id),
		itemCount: doc.itemCount ?? doc.items.length,
		myFavourite: favourites.has(String(doc._id)),
		score: doc.score ?? 0,
		thumbnails,
		title: doc.title,
		updatedAt: (doc.updatedAt ?? doc.createdAt).toISOString(),
		visibility: doc.visibility ?? "public",
	};
}

/** Cards for a page of collections (authors, favourites, mosaics: 3 queries). */
export async function collectionCards(
	docs: readonly CollectionDoc[],
	actor: Actor | null
): Promise<CollectionCard[]> {
	const heads = docs.flatMap((d) =>
		d.items.slice(0, MOSAIC_SCAN).map((item) => item.submissionId)
	);
	const [authors, favourites, subs] = await Promise.all([
		loadAuthors(docs.map((d) => d.userId)),
		favouritesAmong(
			actor,
			"collection",
			docs.map((d) => d._id)
		),
		heads.length
			? WorkshopSubmissionModel.find({ _id: { $in: heads } })
					.select({ deleted: 1, result: 1, thumbnail: 1 })
					.lean()
			: Promise.resolve([]),
	]);
	const thumbs = thumbsOf(subs);
	return docs.map((d) => toCard(d, authors, favourites, thumbs));
}

/** List fields: everything but the description, and only the leading items. */
export const COLLECTION_CARD_FIELDS = {
	description: 0,
	items: { $slice: MOSAIC_SCAN },
} as const;

export interface CollectionListQuery {
	/** SteamID64 of the maker ("this player's public collections"). */
	by?: string;
	page: number;
	/** `mine`: the caller's own collections, unlisted ones included. */
	scope?: "mine";
	search?: string;
	sort: CollectionSort;
}

/**
 * GET /collections: public collections, 24 per page. `scope=mine` lists the
 * caller's own instead (public and unlisted), which needs a session.
 */
export async function listCollections(
	actor: Actor | null,
	query: CollectionListQuery
): Promise<CollectionList> {
	const page = { limit: WORKSHOP_COLLECTIONS_PAGE_SIZE, page: query.page };
	const mine = query.scope === "mine";
	const filter: Record<string, unknown> = mine
		? { deleted: false }
		: { ...PUBLIC };
	if (mine) {
		if (!actor) {
			throw new WorkshopError(
				401,
				"UNAUTHORIZED",
				"Sign in to see your collections"
			);
		}
		filter.userId = toObjectId(actor.id);
	} else if (query.by) {
		const owner = await ProfileModel.findOne({ steamId: query.by })
			.select({ userId: 1 })
			.lean();
		if (!owner) {
			return pageResult([], 0, page);
		}
		filter.userId = owner.userId;
	}
	const q = query.search?.trim();
	if (q) {
		filter.$text = phraseSearch(q.slice(0, 100));
	}
	const run = () =>
		Promise.all([
			WorkshopCollectionModel.countDocuments(
				filter,
				q ? { maxTimeMS: SEARCH_MAX_TIME_MS } : {}
			),
			WorkshopCollectionModel.find(filter)
				.select(COLLECTION_CARD_FIELDS)
				.sort(SORTS[query.sort])
				.skip((query.page - 1) * WORKSHOP_COLLECTIONS_PAGE_SIZE)
				.limit(WORKSHOP_COLLECTIONS_PAGE_SIZE)
				.maxTimeMS(q ? SEARCH_MAX_TIME_MS : 0)
				.lean<CollectionDoc[]>(),
		]);
	const [total, docs] = await (q ? inSearchSlot(run) : run());
	return pageResult(await collectionCards(docs, actor), total, page);
}

/** GET /collections/featured: staff picks, newest pick first. */
export async function listFeaturedCollections(
	actor: Actor | null
): Promise<FeaturedCollections> {
	const docs = await WorkshopCollectionModel.find({ ...PUBLIC, featured: true })
		.select(COLLECTION_CARD_FIELDS)
		.sort("-featuredAt -_id")
		.limit(WORKSHOP_FEATURED_COLLECTIONS_MAX)
		.lean<CollectionDoc[]>();
	return { items: await collectionCards(docs, actor) };
}

/**
 * GET /collections/mine[?submission=]: the caller's collections, newest
 * first, each marked when it already holds `submissionId`.
 */
export async function listMyCollections(
	actor: Actor,
	submissionId?: string
): Promise<MyCollections> {
	const mine = { deleted: false, userId: toObjectId(actor.id) };
	const [docs, holding] = await Promise.all([
		WorkshopCollectionModel.find(mine)
			.select({ itemCount: 1, title: 1, visibility: 1 })
			.sort("-createdAt -_id")
			.limit(WORKSHOP_COLLECTIONS_MAX)
			.lean<
				Pick<CollectionDoc, "_id" | "itemCount" | "title" | "visibility">[]
			>(),
		submissionId
			? WorkshopCollectionModel.find({
					...mine,
					"items.submissionId": toObjectId(submissionId),
				})
					.select({ _id: 1 })
					.lean()
			: Promise.resolve([]),
	]);
	const contains = new Set(holding.map((d) => String(d._id)));
	return {
		items: docs.map((d) => ({
			contains: contains.has(String(d._id)),
			id: String(d._id),
			itemCount: d.itemCount ?? 0,
			title: d.title,
			visibility: d.visibility ?? "public",
		})),
		max: WORKSHOP_COLLECTIONS_MAX,
	};
}

/**
 * GET /collections/:id. Visitors get the items that are still available;
 * deleted and closed submissions drop out (counted in `hiddenCount`). The
 * owner gets every row, so the order they send back names every item and
 * they can remove the ones that are gone.
 */
export async function getCollectionDetail(
	id: string,
	actor: Actor | null
): Promise<CollectionDetail> {
	const doc = await findCollection(id);
	const owner = Boolean(actor && String(doc.userId) === actor.id);
	const mod = isModerator(shownRole(actor?.role));
	const subs: SubmissionDoc[] = doc.items.length
		? await WorkshopSubmissionModel.find({
				_id: { $in: doc.items.map((item) => item.submissionId) },
			}).lean()
		: [];
	const byId = new Map(subs.map((s) => [String(s._id), s]));
	// A deleted submission never gets a card, for the owner neither.
	const shown = doc.items.flatMap((item) => {
		const sub = byId.get(String(item.submissionId));
		return sub && !sub.deleted && (owner || !isHiddenInCollections(sub))
			? [sub]
			: [];
	});
	const [cards, authors, favourites] = await Promise.all([
		submissionCards(shown, actor),
		loadAuthors([doc.userId]),
		favouritesAmong(actor, "collection", [doc._id]),
	]);
	const cardById = new Map(cards.map((card) => [card.id, card]));
	const items: CollectionItem[] = [];
	let hiddenCount = 0;
	for (const item of doc.items) {
		const submissionId = String(item.submissionId);
		const sub = byId.get(submissionId);
		const hidden = !sub || isHiddenInCollections(sub);
		if (hidden && !owner) {
			hiddenCount += 1;
			continue;
		}
		items.push({
			addedAt: item.addedAt.toISOString(),
			hidden,
			submission: cardById.get(submissionId) ?? null,
			submissionId,
		});
	}
	return {
		collection: {
			...toCard(doc, authors, favourites, thumbsOf(subs)),
			coverUrl: doc.cover ?? "",
			description: doc.description ?? "",
			descriptionHtml: renderContentMarkdown(doc.description ?? ""),
		},
		hiddenCount,
		items,
		permissions: {
			canEdit: owner,
			canFeature: mod && (doc.visibility ?? "public") === "public",
			canTakeDown: mod && !owner,
		},
	};
}

/** "In N collections": public collections that hold a submission. */
export async function collectionsOfSubmission(
	submissionId: ObjectId
): Promise<SubmissionCollections> {
	const filter = { ...PUBLIC, "items.submissionId": submissionId };
	const [count, docs] = await Promise.all([
		WorkshopCollectionModel.countDocuments(filter),
		WorkshopCollectionModel.find(filter)
			.select({ favouriteCount: 1, itemCount: 1, title: 1, userId: 1 })
			.sort("-favouriteCount -_id")
			.limit(TOP_COLLECTIONS)
			.lean<
				Pick<
					CollectionDoc,
					"_id" | "favouriteCount" | "itemCount" | "title" | "userId"
				>[]
			>(),
	]);
	const authors = await loadAuthors(docs.map((d) => d.userId));
	return {
		count,
		top: docs.map((d) => ({
			author: authorOf(authors, d.userId),
			favouriteCount: Math.max(0, d.favouriteCount ?? 0),
			id: String(d._id),
			itemCount: d.itemCount ?? 0,
			title: d.title,
		})),
	};
}
