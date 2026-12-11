// /api/workshop/collections: player-made, ordered lists of submissions.
//
//   GET    /?search&sort&page&by        public collections (24 per page)
//   GET    /featured                    staff picks (the "Featured" row)
//   GET    /mine[?submission]           the caller's collections
//   POST   /                            create (up to 50 per player)
//   GET    /:id                         detail (unlisted: by link)
//   PATCH  /:id                         edit (owner)
//   DELETE /:id                         delete (owner)
//   POST   /:id/takedown                remove (mod, with a reason)
//   PUT    /:id/featured                { featured } (mod)
//   PUT    /:id/favourite               { favourited }
//   PUT    /:id/items/:submissionId     add (owner, up to 200, each once)
//   DELETE /:id/items/:submissionId     remove (owner)
//   PUT    /:id/order                   { order } the whole order (owner)
//
// Nothing here moves credits, gems or items.
import { staffReasonSchema } from "@hype/contracts/admin";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireRole, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	getCollectionDetail,
	listCollections,
	listFeaturedCollections,
	listMyCollections,
} from "../../services/workshop/collection-queries";
import {
	addCollectionItem,
	createCollection,
	deleteCollection,
	removeCollectionItem,
	reorderCollection,
	setCollectionFeatured,
	takeDownCollection,
	updateCollection,
} from "../../services/workshop/collections";
import { setFavourite } from "../../services/workshop/favourites";
import { actorOf, idParam, optionalActor } from "./schemas";
import {
	collectionBody,
	collectionDetailResponse,
	collectionItemParam,
	collectionListQuery,
	collectionPageResponse,
	favouriteBody,
	favouriteResponse,
	featuredBody,
	featuredCollectionsResponse,
	featuredResponse,
	idResponse,
	itemsResponse,
	mineQuery,
	myCollectionsResponse,
	okResponse,
	orderBody,
} from "./social-schemas";

const NOT_YOURS = [
	{ code: "FORBIDDEN", status: 403 },
	{ code: "NOT_FOUND", status: 404 },
];

export const collectionRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: collectionPageResponse,
			summary: "Public workshop collections (24 per page)",
		}),
		validate("query", collectionListQuery),
		async (c) =>
			c.json(await listCollections(optionalActor(c), c.req.valid("query")))
	)
	.get(
		"/featured",
		describe({
			response: featuredCollectionsResponse,
			summary: "Featured workshop collections",
		}),
		async (c) => c.json(await listFeaturedCollections(optionalActor(c)))
	)
	.get(
		"/mine",
		describe({
			response: myCollectionsResponse,
			summary: "My workshop collections",
		}),
		requireUser,
		validate("query", mineQuery),
		async (c) =>
			c.json(
				await listMyCollections(actorOf(c), c.req.valid("query").submission)
			)
	)
	.post(
		"/",
		describe({
			errors: [{ code: "COLLECTIONS_LIMIT", status: 409 }],
			response: idResponse,
			status: 201,
			summary: "Create a workshop collection",
		}),
		requireUser,
		rateLimit({
			key: "workshop.collection.create",
			max: 20,
			windowMs: 3_600_000,
		}),
		idempotent(),
		validate("json", collectionBody),
		async (c) =>
			c.json(await createCollection(actorOf(c), c.req.valid("json")), 201)
	)
	.get(
		"/:id",
		describe({
			response: collectionDetailResponse,
			summary: "A workshop collection with its items in order",
		}),
		validate("param", idParam),
		async (c) =>
			c.json(
				await getCollectionDetail(c.req.valid("param").id, optionalActor(c))
			)
	)
	.patch(
		"/:id",
		describe({
			errors: NOT_YOURS,
			response: idResponse,
			summary: "Edit your workshop collection",
		}),
		requireUser,
		rateLimit({
			key: "workshop.collection.edit",
			max: 60,
			windowMs: 3_600_000,
		}),
		idempotent(),
		validate("param", idParam),
		validate("json", collectionBody),
		async (c) =>
			c.json(
				await updateCollection(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	.delete(
		"/:id",
		describe({
			errors: NOT_YOURS,
			response: okResponse,
			summary: "Delete your workshop collection",
		}),
		requireUser,
		rateLimit({
			key: "workshop.collection.delete",
			max: 60,
			windowMs: 3_600_000,
		}),
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await deleteCollection(actorOf(c), c.req.valid("param").id))
	)
	.post(
		"/:id/takedown",
		describe({
			response: okResponse,
			summary: "Remove a workshop collection (staff, with a reason)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await takeDownCollection(
					staffActorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason
				)
			)
	)
	.put(
		"/:id/featured",
		describe({
			errors: [{ code: "COLLECTION_UNLISTED", status: 409 }],
			response: featuredResponse,
			summary: "Feature a workshop collection, or stop featuring it (staff)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", featuredBody),
		async (c) =>
			c.json(
				await setCollectionFeatured(
					staffActorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").featured
				)
			)
	)
	.put(
		"/:id/favourite",
		describe({
			errors: [
				{ code: "FAVOURITES_LIMIT", status: 409 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: favouriteResponse,
			summary: "Add a collection to your favourites, or remove it",
		}),
		requireUser,
		rateLimit({
			key: "workshop.collection.favourite",
			max: 60,
			windowMs: 60_000,
		}),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", favouriteBody),
		async (c) =>
			c.json(
				await setFavourite(
					actorOf(c),
					"collection",
					c.req.valid("param").id,
					c.req.valid("json").favourited
				)
			)
	)
	.put(
		"/:id/items/:submissionId",
		describe({
			errors: [
				...NOT_YOURS,
				{ code: "COLLECTION_FULL", status: 409 },
				{ code: "SUBMISSION_CLOSED", status: 409 },
			],
			response: itemsResponse,
			summary: "Add a submission to your collection",
		}),
		requireUser,
		rateLimit({
			key: "workshop.collection.item.add",
			max: 120,
			windowMs: 60_000,
		}),
		idempotent({ required: false }),
		validate("param", collectionItemParam),
		async (c) => {
			const { id, submissionId } = c.req.valid("param");
			return c.json(await addCollectionItem(actorOf(c), id, submissionId));
		}
	)
	.delete(
		"/:id/items/:submissionId",
		describe({
			errors: NOT_YOURS,
			response: itemsResponse,
			summary: "Remove a submission from your collection",
		}),
		requireUser,
		rateLimit({
			key: "workshop.collection.item.remove",
			max: 120,
			windowMs: 60_000,
		}),
		idempotent({ required: false }),
		validate("param", collectionItemParam),
		async (c) => {
			const { id, submissionId } = c.req.valid("param");
			return c.json(await removeCollectionItem(actorOf(c), id, submissionId));
		}
	)
	.put(
		"/:id/order",
		describe({
			errors: [
				...NOT_YOURS,
				{ code: "INVALID_ORDER", status: 422 },
				{ code: "COLLECTION_CHANGED", status: 409 },
			],
			response: itemsResponse,
			summary: "Reorder your collection (the whole order in one request)",
		}),
		requireUser,
		rateLimit({ key: "workshop.collection.order", max: 60, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", orderBody),
		async (c) =>
			c.json(
				await reorderCollection(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").order
				)
			)
	);
