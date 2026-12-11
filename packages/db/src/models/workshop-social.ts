// Work package: workshop: votes, favourites and collections.
//
// Votes reuse `WorkshopRating` (./workshop): `response: true` is an upvote,
// `false` a downvote, no row means no vote. The submission keeps the counters
// and the two sort keys below, so the list never counts rows.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/**
 * Vote and favourite fields of `WorkshopSubmission`, spread into its schema.
 * `ratingYes` / `ratingNo` are the legacy names of the up and down counters.
 */
export const submissionSocial = {
	/** Players who favourited it (kept in sync with WorkshopFavourite). */
	favouriteCount: { default: 0, min: 0, type: Number },
	/** Downvotes: COUNT(WorkshopRating.response = false). */
	ratingNo: { default: 0, type: Number },
	/** Upvotes: COUNT(WorkshopRating.response = true). */
	ratingYes: { default: 0, type: Number },
	/** "Best" sort: lower bound of the 95% Wilson interval of the upvote share. */
	voteBest: { default: 0, type: Number },
	/** "Top" sort: upvotes minus downvotes. */
	voteScore: { default: 0, type: Number },
} as const;

/** Schema plugin: list sorts by score, best and favourites (as the other sorts). */
export function indexSubmissionSocial(schema: Schema): void {
	schema.index({ deleted: 1, voteScore: -1, _id: -1 });
	schema.index({ deleted: 1, voteBest: -1, _id: -1 });
	schema.index({ deleted: 1, favouriteCount: -1, _id: -1 });
}

/* -------------------------------------------------------------------------- */
/* WorkshopFavourite: a player's favourite submissions and collections.       */
/* -------------------------------------------------------------------------- */
export const WORKSHOP_FAVOURITE_KINDS = ["submission", "collection"] as const;
export type WorkshopFavouriteKind = (typeof WORKSHOP_FAVOURITE_KINDS)[number];

const workshopFavouriteSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date },
		kind: { enum: WORKSHOP_FAVOURITE_KINDS, required: true, type: String },
		/** WorkshopSubmission or WorkshopCollection id, by `kind`. */
		targetId: { required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "workshop_favourites", versionKey: false }
);
// One favourite per player and target; also "which of this page did I favourite".
workshopFavouriteSchema.index(
	{ userId: 1, kind: 1, targetId: 1 },
	{ unique: true }
);
// "My favourites", newest first.
workshopFavouriteSchema.index({ userId: 1, kind: 1, createdAt: -1, _id: -1 });
// Recount of a target's `favouriteCount`.
workshopFavouriteSchema.index({ kind: 1, targetId: 1 });

export const WorkshopFavouriteModel = defineModel(
	"WorkshopFavourite",
	workshopFavouriteSchema
);
export type WorkshopFavourite = InferSchemaType<typeof workshopFavouriteSchema>;

/* -------------------------------------------------------------------------- */
/* WorkshopCollection: a player-made, ordered list of submissions.            */
/* -------------------------------------------------------------------------- */
export const WORKSHOP_COLLECTION_VISIBILITIES = ["public", "unlisted"] as const;

const collectionItemSchema = new Schema(
	{
		addedAt: { default: Date.now, type: Date },
		submissionId: {
			ref: "WorkshopSubmission",
			required: true,
			type: ObjectId,
		},
	},
	{ _id: false }
);

const workshopCollectionSchema = new Schema(
	{
		/** Optional cover image URL ("" = the first item's thumbnail). */
		cover: { default: "", type: String },
		createdAt: { default: Date.now, type: Date },
		deleted: { default: false, type: Boolean },
		/** Owner or the moderator who took it down. */
		deletedById: { ref: "User", type: ObjectId },
		description: { default: "", type: String }, // markdown
		favouriteCount: { default: 0, min: 0, type: Number },
		/** Staff pick: shown in the "Featured" row. */
		featured: { default: false, type: Boolean },
		featuredAt: { type: Date },
		/** `items.length`, kept by the same update that changes `items`. */
		itemCount: { default: 0, min: 0, type: Number },
		/** The order of this array is the order of the collection. */
		items: { default: [], type: [collectionItemSchema] },
		/** Moderator's reason when taken down. */
		remarks: { default: "", type: String },
		/** "Top" sort: combined net score of the items. */
		score: { default: 0, type: Number },
		steamId: { type: String }, // owner (denormalized)
		title: { required: true, trim: true, type: String },
		updatedAt: { type: Date },
		userId: { ref: "User", required: true, type: ObjectId },
		visibility: {
			default: "public",
			enum: WORKSHOP_COLLECTION_VISIBILITIES,
			type: String,
		},
	},
	{ collection: "workshop_collections", timestamps: true }
);
// Public list sorts (deleted and visibility are equalities).
workshopCollectionSchema.index({
	deleted: 1,
	visibility: 1,
	score: -1,
	_id: -1,
});
workshopCollectionSchema.index({
	deleted: 1,
	visibility: 1,
	createdAt: -1,
	_id: -1,
});
workshopCollectionSchema.index({
	deleted: 1,
	visibility: 1,
	favouriteCount: -1,
	_id: -1,
});
// A player's collections (mine, the per-player cap, "by this player").
workshopCollectionSchema.index({
	userId: 1,
	deleted: 1,
	createdAt: -1,
	_id: -1,
});
// The "Featured" row.
workshopCollectionSchema.index({ featured: 1, deleted: 1, featuredAt: -1 });
// "In N collections" of a submission, and score updates after a vote.
workshopCollectionSchema.index({ "items.submissionId": 1 });
// Public search: phrase `$text`, never an unanchored regex.
workshopCollectionSchema.index(
	{ description: "text", title: "text" },
	{
		default_language: "none",
		name: "workshop_collection_search",
		weights: { title: 5 },
	}
);

export const WorkshopCollectionModel = defineModel(
	"WorkshopCollection",
	workshopCollectionSchema
);
export type WorkshopCollection = InferSchemaType<
	typeof workshopCollectionSchema
>;
