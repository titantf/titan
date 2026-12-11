// Favourites of workshop submissions and collections (the FavoriteServer
// pattern: an explicit target state, a cap per player) with a denormalised
// `favouriteCount` on the target, moved in the same transaction as the row.
// A favourite never pays anything.
import type {
	CollectionList,
	FavouriteSubmissionList,
	SetFavouriteResult,
} from "@hype/contracts/workshop-social";
import type { WorkshopFavouriteKind } from "@hype/db";
import {
	mongoose,
	WorkshopCollectionModel,
	WorkshopFavouriteModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";
import type { CollectionDoc } from "./collection-queries";
import {
	COLLECTION_CARD_FIELDS,
	collectionCards,
	findCollection,
} from "./collection-queries";
import type { Actor, ClientSession, ObjectId } from "./common";
import {
	deletedFilter,
	notFoundError,
	toObjectId,
	WorkshopError,
} from "./common";
import {
	WORKSHOP_COLLECTIONS_PAGE_SIZE,
	WORKSHOP_FAVOURITES_MAX,
} from "./social-rules";
import { retryOnDuplicate, SOCIAL_TX_RETRIES } from "./social-tx";
import { favouriteIds, submissionCards } from "./submission-cards";
import { findVisibleSubmission } from "./submission-queries";
import { WORKSHOP_PAGE_SIZE } from "./submission-rules";

const LABEL: Record<WorkshopFavouriteKind, string> = {
	collection: "Collection",
	submission: "Submission",
};

const limitError = (kind: WorkshopFavouriteKind) =>
	new WorkshopError(
		409,
		"FAVOURITES_LIMIT",
		`You can favourite up to ${WORKSHOP_FAVOURITES_MAX} ${kind}s. Remove one first.`
	);

/** Move the target's counter and return the new value. */
async function moveCount(
	kind: WorkshopFavouriteKind,
	targetId: ObjectId,
	delta: number,
	session: ClientSession
): Promise<number> {
	const options = {
		returnDocument: "after",
		session,
		timestamps: false,
	} as const;
	const update = { $inc: { favouriteCount: delta } };
	const updated =
		kind === "submission"
			? await WorkshopSubmissionModel.findOneAndUpdate(
					{ _id: targetId },
					update,
					options
				)
					.select({ favouriteCount: 1 })
					.lean()
			: await WorkshopCollectionModel.findOneAndUpdate(
					{ _id: targetId },
					update,
					options
				)
					.select({ favouriteCount: 1 })
					.lean();
	return Math.max(0, updated?.favouriteCount ?? 0);
}

async function readCount(
	kind: WorkshopFavouriteKind,
	targetId: ObjectId,
	session: ClientSession
): Promise<number> {
	const doc =
		kind === "submission"
			? await WorkshopSubmissionModel.findById(targetId)
					.session(session)
					.select({ favouriteCount: 1 })
					.lean()
			: await WorkshopCollectionModel.findById(targetId)
					.session(session)
					.select({ favouriteCount: 1 })
					.lean();
	return Math.max(0, doc?.favouriteCount ?? 0);
}

/** Add or remove the row and move the counter, in one transaction. */
function writeFavourite(
	userId: ObjectId,
	kind: WorkshopFavouriteKind,
	targetId: ObjectId,
	favourited: boolean
) {
	return retryOnDuplicate(() =>
		withTransaction(
			async (session) => {
				const key = { kind, targetId, userId };
				const existing = await WorkshopFavouriteModel.findOne(key)
					.session(session)
					.select({ _id: 1 })
					.lean();
				if (Boolean(existing) === favourited) {
					return {
						changed: false,
						favouriteCount: await readCount(kind, targetId, session),
					};
				}
				if (favourited) {
					await WorkshopFavouriteModel.create([key], { session });
				} else {
					await WorkshopFavouriteModel.deleteOne(key).session(session);
				}
				return {
					changed: true,
					favouriteCount: await moveCount(
						kind,
						targetId,
						favourited ? 1 : -1,
						session
					),
				};
			},
			{ maxRetries: SOCIAL_TX_RETRIES }
		)
	);
}

/**
 * PUT /submissions/:id/favourite, PUT /collections/:id/favourite
 * `{ favourited }`: the explicit target state, so a retry never flips it
 * back. Up to 500 favourites per player and kind. Removing a favourite also
 * works when the target was deleted since.
 */
export async function setFavourite(
	actor: Actor,
	kind: WorkshopFavouriteKind,
	id: string,
	favourited: boolean
): Promise<SetFavouriteResult> {
	if (!mongoose.Types.ObjectId.isValid(id)) {
		throw notFoundError(LABEL[kind]);
	}
	const userId = toObjectId(actor.id);
	const targetId = toObjectId(id);
	if (!favourited) {
		const { favouriteCount } = await writeFavourite(
			userId,
			kind,
			targetId,
			false
		);
		return { favouriteCount, favourited: false };
	}
	// Deleted targets cannot be favourited (404); unlisted collections can.
	if (kind === "submission") {
		await findVisibleSubmission(id, null);
	} else {
		await findCollection(id);
	}
	const mine = { kind, userId };
	const already = await WorkshopFavouriteModel.exists({ ...mine, targetId });
	if (
		!already &&
		(await WorkshopFavouriteModel.countDocuments(mine)) >=
			WORKSHOP_FAVOURITES_MAX
	) {
		throw limitError(kind);
	}
	const { changed, favouriteCount } = await writeFavourite(
		userId,
		kind,
		targetId,
		true
	);
	// The count above and the insert are separate steps: favourites racing
	// past it are undone here, so a player never keeps more than the cap.
	if (
		changed &&
		(await WorkshopFavouriteModel.countDocuments(mine)) >
			WORKSHOP_FAVOURITES_MAX
	) {
		await writeFavourite(userId, kind, targetId, false);
		throw limitError(kind);
	}
	return { favouriteCount, favourited: true };
}

/** Keep the ids that are in `alive`, in their order, and cut one page. */
function pageOf(
	ids: readonly ObjectId[],
	alive: Set<string>,
	page: number,
	size: number
) {
	const kept = ids.filter((id) => alive.has(String(id)));
	return {
		ids: kept.slice((page - 1) * size, page * size),
		total: kept.length,
	};
}

/**
 * GET /favourites/submissions: the caller's favourite submissions, newest
 * favourite first, 30 per page. Deleted submissions drop out.
 */
export async function listFavouriteSubmissions(
	actor: Actor,
	page: number
): Promise<FavouriteSubmissionList> {
	const ids = await favouriteIds(actor, "submission");
	const alive = await WorkshopSubmissionModel.find({
		_id: { $in: ids },
		...deletedFilter(false),
	})
		.select({ _id: 1 })
		.lean();
	const cut = pageOf(
		ids,
		new Set(alive.map((d) => String(d._id))),
		page,
		WORKSHOP_PAGE_SIZE
	);
	const docs = await WorkshopSubmissionModel.find({
		_id: { $in: cut.ids },
	}).lean();
	const byId = new Map(docs.map((d) => [String(d._id), d]));
	const ordered = cut.ids.flatMap((id) => {
		const doc = byId.get(String(id));
		return doc ? [doc] : [];
	});
	return pageResult(await submissionCards(ordered, actor), cut.total, {
		limit: WORKSHOP_PAGE_SIZE,
		page,
	});
}

/**
 * GET /favourites/collections: the caller's favourite collections, newest
 * favourite first, 24 per page. Deleted collections drop out; unlisted ones
 * the caller favourited stay.
 */
export async function listFavouriteCollections(
	actor: Actor,
	page: number
): Promise<CollectionList> {
	const ids = await favouriteIds(actor, "collection");
	const alive = await WorkshopCollectionModel.find({
		_id: { $in: ids },
		deleted: false,
	})
		.select({ _id: 1 })
		.lean();
	const cut = pageOf(
		ids,
		new Set(alive.map((d) => String(d._id))),
		page,
		WORKSHOP_COLLECTIONS_PAGE_SIZE
	);
	const docs = await WorkshopCollectionModel.find({ _id: { $in: cut.ids } })
		.select(COLLECTION_CARD_FIELDS)
		.lean<CollectionDoc[]>();
	const byId = new Map(docs.map((d) => [String(d._id), d]));
	const ordered = cut.ids.flatMap((id) => {
		const doc = byId.get(String(id));
		return doc ? [doc] : [];
	});
	return pageResult(await collectionCards(ordered, actor), cut.total, {
		limit: WORKSHOP_COLLECTIONS_PAGE_SIZE,
		page,
	});
}
