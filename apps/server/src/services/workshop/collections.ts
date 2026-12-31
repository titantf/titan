// Workshop collections: writes. A collection is one document whose `items`
// array is the order, so adding, removing and reordering are single atomic
// updates (no duplicates, never above the item limit). Reads live in
// ./collection-queries. Nothing here moves credits, gems or items.
import type {
	CollectionFeaturedResult,
	CollectionItemsResult,
	CollectionVisibility,
} from "@hype/contracts/workshop-social";
import { WorkshopCollectionModel, WorkshopSubmissionModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { type CollectionDoc, findCollection } from "./collection-queries";
import {
	type Actor,
	forbiddenError,
	notFoundError,
	notifyUser,
	type ObjectId,
	toObjectId,
	WorkshopError,
} from "./common";
import {
	isHiddenInCollections,
	reorderProblem,
	WORKSHOP_COLLECTION_ITEMS_MAX,
	WORKSHOP_COLLECTIONS_MAX,
} from "./social-rules";
import { findVisibleSubmission } from "./submission-queries";

export interface CollectionInput {
	cover: string;
	description: string;
	title: string;
	visibility: CollectionVisibility;
}

const limitError = () =>
	new WorkshopError(
		409,
		"COLLECTIONS_LIMIT",
		`You can have up to ${WORKSHOP_COLLECTIONS_MAX} collections. Delete one first.`
	);

const ownedBy = (userId: ObjectId) =>
	WorkshopCollectionModel.countDocuments({ deleted: false, userId });

/** The caller's own collection, or 404 / 403. */
async function ownCollection(actor: Actor, id: string): Promise<CollectionDoc> {
	const doc = await findCollection(id);
	if (String(doc.userId) !== actor.id) {
		throw forbiddenError("This is not your collection");
	}
	return doc;
}

const holds = (doc: CollectionDoc, submissionId: string): boolean =>
	doc.items.some((item) => String(item.submissionId) === submissionId);

const netScore = (sub: {
	ratingNo?: number | null;
	ratingYes?: number | null;
}) => (sub.ratingYes ?? 0) - (sub.ratingNo ?? 0);

/** POST /collections: up to 50 per player. */
export async function createCollection(
	actor: Actor,
	input: CollectionInput
): Promise<{ id: string }> {
	const userId = toObjectId(actor.id);
	if ((await ownedBy(userId)) >= WORKSHOP_COLLECTIONS_MAX) {
		throw limitError();
	}
	const id = await withTransaction(async (session) => {
		const [doc] = await WorkshopCollectionModel.create(
			[{ ...input, steamId: actor.steamId ?? undefined, userId }],
			{ session }
		);
		if (!doc) {
			throw new Error("insert failed");
		}
		return doc._id;
	});
	// The count and the insert are separate steps: creations racing past the
	// count are undone here, so a player never keeps more than the limit.
	if ((await ownedBy(userId)) > WORKSHOP_COLLECTIONS_MAX) {
		await WorkshopCollectionModel.deleteOne({ _id: id, userId });
		throw limitError();
	}
	return { id: String(id) };
}

/**
 * PATCH /collections/:id: owner only, and only the fields of `input` (#6095).
 * An unlisted collection is not featured.
 */
export async function updateCollection(
	actor: Actor,
	id: string,
	input: Partial<CollectionInput>
): Promise<{ id: string }> {
	const doc = await ownCollection(actor, id);
	await WorkshopCollectionModel.updateOne(
		{ _id: doc._id, deleted: false, userId: doc.userId },
		{
			$set:
				input.visibility === "unlisted" ? { ...input, featured: false } : input,
		}
	);
	return { id: String(doc._id) };
}

/** DELETE /collections/:id: owner only (soft delete; favourites of it lapse). */
export async function deleteCollection(
	actor: Actor,
	id: string
): Promise<{ ok: true }> {
	const doc = await ownCollection(actor, id);
	await WorkshopCollectionModel.updateOne(
		{ _id: doc._id, deleted: false, userId: doc.userId },
		{
			$set: {
				deleted: true,
				deletedById: toObjectId(actor.id),
				featured: false,
			},
		}
	);
	return { ok: true };
}

/**
 * POST /collections/:id/takedown: moderators, with a reason. Soft delete,
 * a staff log row and a notification to the owner, in one transaction.
 */
export async function takeDownCollection(
	staff: StaffActor,
	id: string,
	reason: string
): Promise<{ ok: true }> {
	const doc = await findCollection(id);
	await withTransaction(async (session) => {
		// Two moderators at once: the first one's reason and message stay.
		const res = await WorkshopCollectionModel.updateOne(
			{ _id: doc._id, deleted: false },
			{
				$set: {
					deleted: true,
					deletedById: toObjectId(staff.id),
					featured: false,
					remarks: reason,
				},
			},
			{ session }
		);
		if (res.matchedCount === 0) {
			throw notFoundError("Collection");
		}
		await logStaffAction(
			staff,
			`took down workshop collection ${doc._id} "${doc.title}" of user ${doc.userId} (reason: ${reason})`,
			{ session }
		);
		await notifyUser(
			doc.userId,
			{
				message: `Your workshop collection "${doc.title}" was removed by a moderator. (Reason: ${reason})`,
				payload: {
					collectionId: String(doc._id),
					href: "/workshop/collections",
				},
				title: "Workshop Collection Removed",
				type: "workshop.collection_removed",
			},
			session
		);
	});
	return { ok: true };
}

/**
 * PUT /collections/:id/featured: moderators. Featured collections show
 * first, in the "Featured" row; only public ones can be featured.
 */
export async function setCollectionFeatured(
	staff: StaffActor,
	id: string,
	featured: boolean
): Promise<CollectionFeaturedResult> {
	const doc = await findCollection(id);
	if (featured && (doc.visibility ?? "public") !== "public") {
		throw new WorkshopError(
			409,
			"COLLECTION_UNLISTED",
			"Only public collections can be featured"
		);
	}
	if (Boolean(doc.featured) === featured) {
		return { featured };
	}
	await withTransaction(async (session) => {
		await WorkshopCollectionModel.updateOne(
			{ _id: doc._id },
			featured
				? { $set: { featured: true, featuredAt: new Date() } }
				: { $set: { featured: false }, $unset: { featuredAt: 1 } },
			{ session, timestamps: false }
		);
		await logStaffAction(
			staff,
			`${featured ? "featured" : "unfeatured"} workshop collection ${doc._id} "${doc.title}"`,
			{ session }
		);
	});
	return { featured };
}

/**
 * PUT /collections/:id/items/:submissionId: add a submission at the end.
 * Adding one that is already there changes nothing (a retry is safe).
 */
export async function addCollectionItem(
	actor: Actor,
	id: string,
	submissionId: string
): Promise<CollectionItemsResult> {
	const doc = await ownCollection(actor, id);
	const sub = await findVisibleSubmission(submissionId, null);
	if (isHiddenInCollections(sub)) {
		throw new WorkshopError(
			409,
			"SUBMISSION_CLOSED",
			"A closed submission cannot be added to a collection"
		);
	}
	if (holds(doc, submissionId)) {
		return { itemCount: doc.items.length };
	}
	const updated = await WorkshopCollectionModel.findOneAndUpdate(
		{
			_id: doc._id,
			deleted: false,
			itemCount: { $lt: WORKSHOP_COLLECTION_ITEMS_MAX },
			"items.submissionId": { $ne: sub._id },
			userId: doc.userId,
		},
		{
			$inc: { itemCount: 1, score: netScore(sub) },
			$push: { items: { addedAt: new Date(), submissionId: sub._id } },
		},
		{ returnDocument: "after" }
	)
		.select({ itemCount: 1 })
		.lean();
	if (updated) {
		return { itemCount: updated.itemCount ?? 0 };
	}
	// Nothing matched: a concurrent request added it, or the collection is full.
	const now = await findCollection(id);
	if (holds(now, submissionId)) {
		return { itemCount: now.items.length };
	}
	throw new WorkshopError(
		409,
		"COLLECTION_FULL",
		`A collection holds up to ${WORKSHOP_COLLECTION_ITEMS_MAX} submissions`
	);
}

/** DELETE /collections/:id/items/:submissionId: also for a deleted submission. */
export async function removeCollectionItem(
	actor: Actor,
	id: string,
	submissionId: string
): Promise<CollectionItemsResult> {
	const doc = await ownCollection(actor, id);
	if (!holds(doc, submissionId)) {
		return { itemCount: doc.items.length };
	}
	const target = toObjectId(submissionId);
	const sub = await WorkshopSubmissionModel.findById(target)
		.select({ ratingNo: 1, ratingYes: 1 })
		.lean();
	const updated = await WorkshopCollectionModel.findOneAndUpdate(
		{ _id: doc._id, "items.submissionId": target, userId: doc.userId },
		{
			$inc: { itemCount: -1, score: sub ? -netScore(sub) : 0 },
			$pull: { items: { submissionId: target } },
		},
		{ returnDocument: "after" }
	)
		.select({ itemCount: 1 })
		.lean();
	return { itemCount: updated?.itemCount ?? Math.max(0, doc.items.length - 1) };
}

/**
 * PUT /collections/:id/order: the whole new order in one request. It must
 * name exactly the submissions the collection holds, each once.
 */
export async function reorderCollection(
	actor: Actor,
	id: string,
	order: readonly string[]
): Promise<CollectionItemsResult> {
	const doc = await ownCollection(actor, id);
	const problem = reorderProblem(
		doc.items.map((item) => String(item.submissionId)),
		order
	);
	if (problem) {
		throw new WorkshopError(422, "INVALID_ORDER", problem);
	}
	if (order.length === 0) {
		return { itemCount: 0 };
	}
	const byId = new Map(
		doc.items.map((item) => [String(item.submissionId), item])
	);
	const items = order.flatMap((submissionId) => {
		const item = byId.get(submissionId);
		return item ? [item] : [];
	});
	// Written only while the collection still holds exactly these items: an
	// add or remove that landed after the read is never overwritten.
	const result = await WorkshopCollectionModel.updateOne(
		{
			_id: doc._id,
			deleted: false,
			items: { $size: items.length },
			"items.submissionId": { $all: items.map((item) => item.submissionId) },
			userId: doc.userId,
		},
		{ $set: { items } }
	);
	if (result.matchedCount === 0) {
		throw new WorkshopError(
			409,
			"COLLECTION_CHANGED",
			"The collection changed in the meantime. Reload and try again"
		);
	}
	return { itemCount: items.length };
}
