// Work package: workshop: the Mission Maker mission of a submission
// (titantf/titan#1490, #1531).
//
// A submission of type "Mission" that came from the Mission Maker holds its own
// copy of the mission in `mission`. The server writes it from the saved mission,
// so later edits there change nothing until the maker sends a new version.
// `result` of the submission is the only status:
//   pending → accepted (saved to mission pools) | changes | closed_mod
//   changes, accepted, closed, closed_mod → pending (a new version)
// Other submissions, and the missions of the old site, have no `mission`.
import { MISSION_TIERS } from "@hype/contracts/staff-map-pools";
import { Schema, type Types } from "mongoose";

const { ObjectId } = Schema.Types;

const CHECK_LEVELS = ["error", "warning"] as const;

const checkSchema = new Schema(
	{
		level: { enum: CHECK_LEVELS, required: true, type: String },
		message: { maxlength: 500, required: true, type: String },
	},
	{ _id: false }
);

const testSchema = new Schema(
	{
		at: { required: true, type: Date },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
	},
	{ _id: false }
);

const waveSchema = new Schema(
	{
		credits: { required: true, type: Number },
		robots: { required: true, type: Number },
		tanks: { required: true, type: Number },
	},
	{ _id: false }
);

/**
 * `mission` of `WorkshopSubmission`, spread into its schema. Plain nested paths
 * without `required` or defaults: a submission of another type stays without
 * it. The server writes every field; `StoredWorkshopMission` has the types.
 */
export const submissionMission = {
	mission: {
		/** Players may open a copy of it in the Mission Maker. */
		allowCopy: { type: Boolean },
		/** Its `missionName`; written when the maker sends in a version after it. */
		approvedName: { maxlength: 63, type: String },
		/** The newest version that staff approved. */
		approvedVersion: { type: Number },
		/** What the checks said that staff should read (warnings). */
		checks: { default: undefined, type: [checkSchema] },
		/** Credits of all waves together. */
		credits: { type: Number },
		decidedAt: { type: Date },
		decidedById: { ref: "User", type: ObjectId },
		map: { maxlength: 63, type: String },
		/** The saved mission (Tf2Creation) it is a copy of. */
		missionId: { ref: "Tf2Creation", type: ObjectId },
		/** Popfile name without `.pop`; starts with `<map>_`. */
		missionName: { maxlength: 63, type: String },
		/** The name in the Mission Maker. */
		name: { maxlength: 80, type: String },
		needsRafmod: { type: Boolean },
		/**
		 * The file as the server wrote it. Left out of every read: ask for it with
		 * `.select("+mission.popfile")`. Never name `mission` alone in a
		 * projection, that brings it along.
		 */
		popfile: { select: false, type: String },
		/** Share slug of the saved mission, for its maker and staff. */
		slug: { maxlength: 32, type: String },
		/** When this version was sent in. */
		submittedAt: { type: Date },
		/** Servers whose mission pool staff saved it to for a test. */
		tests: { default: undefined, type: [testSchema] },
		/** Difficulty: the maker's guess until staff approve it. */
		tier: { enum: MISSION_TIERS, type: String },
		/** 1, and one more each time the maker sends it in again. */
		version: { type: Number },
		waveCount: { type: Number },
		waveList: { default: undefined, type: [waveSchema] },
	},
};

/** The stored `mission`, for `lean` reads. */
export interface StoredWorkshopMission {
	allowCopy: boolean;
	approvedName?: string | null;
	approvedVersion?: number | null;
	checks: { level: (typeof CHECK_LEVELS)[number]; message: string }[];
	credits: number;
	decidedAt?: Date | null;
	decidedById?: Types.ObjectId | null;
	map: string;
	missionId: Types.ObjectId;
	missionName: string;
	name: string;
	needsRafmod: boolean;
	/** Only in a read that asks for `+mission.popfile`. */
	popfile?: string;
	slug: string;
	submittedAt: Date;
	tests: { at: Date; serverId: Types.ObjectId }[];
	tier: (typeof MISSION_TIERS)[number];
	version: number;
	waveCount: number;
	waveList: { credits: number; robots: number; tanks: number }[];
}

/** Schema plugin: one submission per saved mission, the staff list, filters. */
export function indexSubmissionMission(schema: Schema): void {
	const fromMissionMaker = { "mission.missionId": { $exists: true } };
	schema.index(
		{ "mission.missionId": 1 },
		{ partialFilterExpression: fromMissionMaker, unique: true }
	);
	// The staff list per status, oldest waiting first.
	schema.index(
		{ result: 1, "mission.submittedAt": 1, _id: 1 },
		{ partialFilterExpression: fromMissionMaker }
	);
	// The Workshop filters by map and difficulty.
	schema.index({ "mission.map": 1, "mission.tier": 1 }, { sparse: true });
}
