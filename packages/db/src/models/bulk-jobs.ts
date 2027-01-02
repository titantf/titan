// Bulk jobs (#1721, contracts/bulk-jobs.ts): one row per press on a bulk
// action (open 7,000 chests), carried out by the `bulk-jobs` job.
//
// `BulkJob` is moved on inside the transaction that does the work of a
// group, so what it counts is exactly what happened: a group that is rolled
// back is not counted, and a retried one is not done twice. `BulkJobDrop`
// holds what the job gave, one row per item, written in that transaction too.
import { BULK_KINDS, BULK_STATUSES } from "@hype/contracts/bulk-jobs";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { Mixed, ObjectId } = Schema.Types;

/** Finished jobs and their drops are removed this long after the end. */
export const BULK_JOB_KEEP_MS = 90 * 24 * 60 * 60 * 1000;

const bulkFailureSchema = new Schema(
	{
		code: { required: true, type: String },
		count: { default: 0, min: 0, type: Number },
		message: { required: true, type: String },
	},
	{ _id: false }
);

const bulkJobSchema = new Schema(
	{
		/**
		 * Set on a job a player's own setting started (#2281), not a press: when it
		 * last got chests or eggs. A setting changed after that ends it.
		 */
		autoAt: { default: null, type: Date },
		/** Best drop so far (contracts BulkDrop). */
		best: { default: null, type: Mixed },
		/** The kept answer of a one-transaction kind (contracts BulkDetail). */
		detail: { default: null, type: Mixed },
		done: { default: 0, min: 0, type: Number },
		/** Set when it ends (BULK_JOB_KEEP_MS later): the TTL index removes it. */
		expiresAt: { type: Date },
		failed: { default: () => [], type: [bulkFailureSchema] },
		/** Things that were refused: never picked again by this job. */
		failedIds: { default: () => [], type: [ObjectId] },
		finishedAt: { default: null, type: Date },
		/** One per press: the same key again is the same job. */
		key: { required: true, type: String },
		kind: { enum: BULK_KINDS, required: true, type: String },
		/** What was worked on, when it is one thing (a card series' title). */
		label: { default: null, type: String },
		/** A worker holds the job until then (a dead worker's claim runs out). */
		lockedUntil: { default: () => new Date(0), type: Date },
		lockToken: { default: null, type: String },
		/** Not before this time: the wait after a group that failed. */
		nextAt: { default: () => new Date(), type: Date },
		/**
		 * What was chosen: `ids` (chests, eggs, contract runs, entries of the
		 * collection book to take out), the next `total` chests or eggs of `itemId`
		 * or of any kind, or a card `series`. An Auto slot (#1772) keeps its `ids` with the item of each (`itemIds`) and its `rules`
		 * (contracts AutoSlotRules). Pets put up for sale (#4585) keep the price of
		 * each, in cents (`prices`).
		 */
		pick: {
			ids: { default: undefined, type: [ObjectId] },
			itemId: { type: ObjectId },
			itemIds: { default: undefined, type: [ObjectId] },
			prices: { default: undefined, type: [Number] },
			rules: { type: Mixed },
			series: { type: Number },
		},
		/** XP, gems and level-ups paid so far (contracts ArcadePlayReward). */
		play: { default: null, type: Mixed },
		reel: { default: false, type: Boolean },
		/** Best drop since the last chat line (#2281). */
		runBest: { default: null, type: Mixed },
		/** Which chest gave what since the last chat line, by its name (#7029). */
		runFrom: { default: null, type: Mixed },
		seen: { default: false, type: Boolean },
		status: { default: "running", enum: BULK_STATUSES, type: String },
		stopping: { default: false, type: Boolean },
		/** How many the chat already told of (#2281). */
		told: { default: 0, min: 0, type: Number },
		total: { min: 1, required: true, type: Number },
		/** Groups in a row that failed; 0 again after one that worked. */
		tries: { default: 0, min: 0, type: Number },
		/** Done but not paid out yet (play XP is paid per 100 chests). */
		unpaid: { default: 0, min: 0, type: Number },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "bulk_jobs", timestamps: true, versionKey: false }
);
// One press is one job.
bulkJobSchema.index({ userId: 1, key: 1 }, { unique: true });
// One running job of a kind per player: two would open the same chests.
bulkJobSchema.index(
	{ userId: 1, kind: 1 },
	{ partialFilterExpression: { status: "running" }, unique: true }
);
// The toast: running or not seen, newest first.
bulkJobSchema.index({ userId: 1, seen: 1, _id: -1 });
// The worker: what is due, the longest waiting first.
bulkJobSchema.index(
	{ nextAt: 1 },
	{ partialFilterExpression: { status: "running" } }
);
bulkJobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const BulkJobModel = defineModel("BulkJob", bulkJobSchema);
export type BulkJobDoc = InferSchemaType<typeof bulkJobSchema>;

const bulkJobDropSchema = new Schema(
	{
		bonus: { default: false, type: Boolean },
		/** Inventory id, when the row is one copy (a hatched pet, #1997). */
		copyId: { type: String },
		count: { default: 0, min: 0, type: Number },
		/** Picture of the egg this pet came out of (#2001). */
		eggImage: { type: String },
		expiresAt: { type: Date },
		/** The item as it was drawn (contracts ItemDef). */
		item: { required: true, type: Mixed },
		jobId: { ref: "BulkJob", required: true, type: ObjectId },
		/**
		 * Item id, plus the Unusual effect, the paint, the Shiny mark and the
		 * bonus mark. A pet is a row of its own, by its inventory id.
		 */
		key: { required: true, type: String },
		/** Best level a copy rolled. */
		level: { default: null, type: Number },
		/** The paint the copies came with (contracts ItemPaintView). */
		paint: { type: Mixed },
		/** What the pet rolled (contracts PetCopyView). */
		pet: { type: Mixed },
		price: { default: 0, type: Number },
		/** Rank of the quality in ITEM_QUALITIES. */
		qualityRank: { default: 0, type: Number },
		/** The copies are Shiny (#313). */
		shiny: { type: Boolean },
		/** Unusual effect id. */
		unusual: { type: Number },
		/** 1 when Unusual, Shiny or a pet with an effect, 2 for an Unusual pet or two of them: before the price within one quality. */
		unusualRank: { default: 0, type: Number },
	},
	{ collection: "bulk_job_drops", timestamps: false, versionKey: false }
);
bulkJobDropSchema.index({ jobId: 1, key: 1 }, { unique: true });
// The result, best first.
bulkJobDropSchema.index({
	jobId: 1,
	qualityRank: -1,
	unusualRank: -1,
	price: -1,
	key: 1,
});
bulkJobDropSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const BulkJobDropModel = defineModel("BulkJobDrop", bulkJobDropSchema);
export type BulkJobDropDoc = InferSchemaType<typeof bulkJobDropSchema>;

// A chest or Pet Egg that reached a player who lets new ones open by
// themselves (#2281). Written in the transaction that gives it, and gone in
// the one that puts it on a job.
const autoOpeningSchema = new Schema(
	{
		at: { required: true, type: Date },
		inventoryId: { ref: "InventoryItem", required: true, type: ObjectId },
		kind: { enum: ["chests", "eggs"], required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "auto_openings", timestamps: false, versionKey: false }
);
autoOpeningSchema.index({ userId: 1, kind: 1, _id: 1 });
export const AutoOpeningModel = defineModel("AutoOpening", autoOpeningSchema);
