// zod request and response schemas of workshop votes, favourites and
// collections (./social.ts, ./collections.ts). Response schemas document the
// routes in OpenAPI; the handlers are typed against @hype/contracts/workshop-social.
import {
	COLLECTION_SORTS,
	COLLECTION_VISIBILITIES,
	WORKSHOP_COLLECTION_DESCRIPTION_MAX,
	WORKSHOP_COLLECTION_ITEMS_MAX,
	WORKSHOP_COLLECTION_TITLE_MAX,
} from "@hype/contracts/workshop-social";
import { REVIEW_RESULTS, WORKSHOP_TYPES } from "@hype/db";
import { z } from "zod";

import { objectId } from "../../lib/http";
import { cleanText } from "../../lib/sanitize";

/* -------------------------------- requests -------------------------------- */

const HTTP_PROTOCOL = /^https?$/;
const STEAM_ID64 = /^\d{17}$/;

export const pageQuery = z.object({
	page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** 1 = upvote, -1 = downvote, 0 = clear the vote. */
export const voteBody = z.object({
	value: z.union([z.literal(1), z.literal(-1), z.literal(0)]),
});

export const favouriteBody = z.object({ favourited: z.boolean() });
export const featuredBody = z.object({ featured: z.boolean() });

const collectionFields = {
	/** '' or an http(s) image URL (never javascript: or data:). */
	cover: z.union([z.literal(""), z.url({ protocol: HTTP_PROTOCOL }).max(2048)]),
	description: z
		.string()
		.max(WORKSHOP_COLLECTION_DESCRIPTION_MAX)
		.transform((s) => cleanText(s, WORKSHOP_COLLECTION_DESCRIPTION_MAX)),
	title: z
		.string()
		.max(WORKSHOP_COLLECTION_TITLE_MAX)
		.transform((s) => cleanText(s, WORKSHOP_COLLECTION_TITLE_MAX))
		.pipe(z.string().min(1, "Title is required")),
	visibility: z.enum(COLLECTION_VISIBILITIES),
};

export const collectionBody = z.object({
	...collectionFields,
	cover: collectionFields.cover.default(""),
	description: collectionFields.description.default(""),
	visibility: collectionFields.visibility.default("public"),
});

/** An edit: a field left out stays as it is, so it has no default here. */
export const collectionEditBody = z.object(collectionFields).partial();

export const collectionListQuery = pageQuery.extend({
	/** SteamID64 of the maker. */
	by: z.string().regex(STEAM_ID64, "Invalid SteamID").optional(),
	/** `mine`: the caller's own collections, unlisted ones included. */
	scope: z.enum(["mine"]).optional(),
	search: z.string().max(100).optional(),
	sort: z.enum(COLLECTION_SORTS).default("top"),
});

export const mineQuery = z.object({ submission: objectId.optional() });

export const collectionItemParam = z.object({
	id: objectId,
	submissionId: objectId,
});

/** The whole new order: every submission of the collection, each once. */
export const orderBody = z.object({
	order: z.array(objectId).max(WORKSHOP_COLLECTION_ITEMS_MAX),
});

/* -------------------------------- responses ------------------------------- */

const author = z.object({
	avatar: z.string(),
	id: z.string(),
	level: z.number(),
	name: z.string(),
	nameColor: z.string(),
	rebirths: z.number().int().min(1).optional(),
	steamId: z.string().nullable(),
});

const voteValue = z.union([z.literal(-1), z.literal(0), z.literal(1)]);

export const voteResponse = z.object({
	downvotes: z.number(),
	myVote: voteValue,
	score: z.number(),
	upvotes: z.number(),
});

export const favouriteResponse = z.object({
	favouriteCount: z.number(),
	favourited: z.boolean(),
});

const submissionCard = z.object({
	author,
	deleted: z.boolean(),
	downvotes: z.number(),
	favouriteCount: z.number(),
	id: z.string(),
	myFavourite: z.boolean(),
	myVote: voteValue,
	rating: z.object({
		enough: z.boolean(),
		no: z.number(),
		percentage: z.number(),
		stars: z.number(),
		total: z.number(),
		yes: z.number(),
	}),
	result: z.enum(REVIEW_RESULTS),
	score: z.number(),
	subtitle: z.string(),
	thumbnail: z.string(),
	title: z.string(),
	type: z.enum(WORKSHOP_TYPES),
	upvotes: z.number(),
});

const page = <T extends z.ZodType>(item: T) =>
	z.object({
		items: z.array(item),
		limit: z.number(),
		page: z.number(),
		pages: z.number(),
		total: z.number(),
	});

export const submissionPageResponse = page(submissionCard);

const collectionCard = z.object({
	author,
	cover: z.string(),
	createdAt: z.string(),
	favouriteCount: z.number(),
	featured: z.boolean(),
	id: z.string(),
	itemCount: z.number(),
	myFavourite: z.boolean(),
	score: z.number(),
	thumbnails: z.array(z.string()),
	title: z.string(),
	updatedAt: z.string(),
	visibility: z.enum(COLLECTION_VISIBILITIES),
});

export const collectionPageResponse = page(collectionCard);
export const featuredCollectionsResponse = z.object({
	items: z.array(collectionCard),
});

export const collectionDetailResponse = z.object({
	collection: collectionCard.extend({
		coverUrl: z.string(),
		description: z.string(),
		descriptionHtml: z.string(),
	}),
	hiddenCount: z.number(),
	items: z.array(
		z.object({
			addedAt: z.string(),
			hidden: z.boolean(),
			submission: submissionCard.nullable(),
			submissionId: z.string(),
		})
	),
	permissions: z.object({
		canEdit: z.boolean(),
		canFeature: z.boolean(),
		canTakeDown: z.boolean(),
	}),
});

export const myCollectionsResponse = z.object({
	items: z.array(
		z.object({
			contains: z.boolean(),
			id: z.string(),
			itemCount: z.number(),
			title: z.string(),
			visibility: z.enum(COLLECTION_VISIBILITIES),
		})
	),
	max: z.number(),
});

export const idResponse = z.object({ id: z.string() });
export const okResponse = z.object({ ok: z.literal(true) });
export const itemsResponse = z.object({ itemCount: z.number() });
export const featuredResponse = z.object({ featured: z.boolean() });
