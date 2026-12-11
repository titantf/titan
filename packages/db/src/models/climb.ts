// The Climb (arcade): runs the server issued, each player's saved look, and
// each player's best per daily tower and of all time.
//
// A run is issued by `start` and closed once by `finish`, which replays the
// steps through the shared engine (`@hype/contracts/climb-replay`); only that
// replay's floor is stored.
import { CLIMB_TEAMS } from "@hype/contracts/climb";
import { TF_CLASSES as CLASSES } from "@hype/contracts/tf2-creations/common";
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/**
 * ClimbRun: one climb from `start` to `finish`. `status` moves once, from
 * `open` to `done` (replayed and counted) or `rejected` (the replay refused
 * the steps); the conditional update on `open` is the exactly-once guard.
 */
const climbRunSchema = new Schema(
	{
		cls: { enum: CLASSES, type: String },
		coins: { type: Number },
		/** The daily tower's number, null on a free climb. */
		day: { default: null, type: Number },
		finishedAt: { type: Date },
		floor: { type: Number },
		mode: { enum: ["daily", "free"], required: true, type: String },
		/** Why the replay refused the steps (`too-fast`, `too-long`, ...). */
		rejectedFor: { type: String },
		seed: { required: true, type: Number },
		startedAt: { default: Date.now, immutable: true, type: Date },
		status: {
			default: "open",
			enum: ["open", "done", "rejected"],
			type: String,
		},
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "climb_runs", versionKey: false }
);
climbRunSchema.index({ userId: 1, startedAt: -1 });

export const ClimbRunModel = defineModel("ClimbRun", climbRunSchema);
export type ClimbRun = InferSchemaType<typeof climbRunSchema>;

/**
 * ClimbBest: a player's best floor on one board. `day` is the daily tower's
 * number, or 0 for the all-time board (daily numbers start at 1). Unique on
 * (userId, day); a better run replaces the row, a tie keeps the earlier one.
 */
const climbBestSchema = new Schema(
	{
		cls: { enum: CLASSES, required: true, type: String },
		coins: { default: 0, type: Number },
		day: { required: true, type: Number },
		floor: { required: true, type: Number },
		/** When this floor was reached (ties rank the earlier run first). */
		reachedAt: { required: true, type: Date },
		runId: { ref: "ClimbRun", required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "climb_bests", versionKey: false }
);
climbBestSchema.index({ userId: 1, day: 1 }, { unique: true });
climbBestSchema.index({ day: 1, floor: -1, reachedAt: 1 });

export const ClimbBestModel = defineModel("ClimbBest", climbBestSchema);
export type ClimbBest = InferSchemaType<typeof climbBestSchema>;

/** ClimbLook: the class and team a player last picked to climb as. */
const climbLookSchema = new Schema(
	{
		cls: { enum: CLASSES, required: true, type: String },
		team: { enum: CLIMB_TEAMS, required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "climb_looks", timestamps: true, versionKey: false }
);
climbLookSchema.index({ userId: 1 }, { unique: true });

export const ClimbLookModel = defineModel("ClimbLook", climbLookSchema);
export type ClimbLook = InferSchemaType<typeof climbLookSchema>;
