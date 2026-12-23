// Mission pools: which Mann vs. Machine missions the game servers play
// (titantf/titan#1488). Missions that ship with the servers are listed in
// apps/server .../map-pools/missions.json; a mission staff approved from the
// Mission Maker (titantf/titan#1490) or uploaded is a ServerMission row with
// its file. A MissionPool switches missions of both kinds on or off for all
// servers, for server templates or for single servers. Changes apply at the
// next map change. Who changed what is in the staff log.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

/** Names are unique whatever their case. */
const ANY_CASE = { locale: "en", strength: 2 } as const;

/* -------------------------------------------------------------------------- */
/* ServerMission - a mission that does not ship with the servers.              */
/* -------------------------------------------------------------------------- */
const serverMissionSchema = new Schema(
	{
		/** Size of `popfile`. */
		bytes: { min: 1, required: true, type: Number },
		label: { maxlength: 80, required: true, trim: true, type: String },
		/** The player who made it; their name is read from here, never copied. */
		makerId: { default: null, ref: "User", type: ObjectId },
		map: { maxlength: 63, required: true, trim: true, type: String },
		/** Popfile name without `.pop`; starts with `<map>_`. */
		name: { maxlength: 63, required: true, trim: true, type: String },
		/** Plays right only with the rafmod server extension. */
		needsRafmod: { default: false, required: true, type: Boolean },
		/** The file, plain ASCII. Left out of reads that do not ask for it. */
		popfile: { required: true, select: false, type: String },
		/** Of `popfile`: a new one makes the servers fetch the file again. */
		sha256: { match: /^[0-9a-f]{64}$/, required: true, type: String },
		source: { enum: ["maker", "upload"], required: true, type: String },
		/** The review record it came from (titantf/titan#1490). */
		submissionId: { default: null, type: ObjectId },
		tier: { maxlength: 20, required: true, type: String },
		waves: { min: 0, required: true, type: Number },
	},
	{ collection: "server_missions", timestamps: true, versionKey: false }
);
serverMissionSchema.index({ name: 1 }, { collation: ANY_CASE, unique: true });

export const ServerMissionModel = defineModel(
	"ServerMission",
	serverMissionSchema
);
export type ServerMission = InferSchemaType<typeof serverMissionSchema>;

/** What a save stores and a version keeps. */
const content = {
	description: { default: "", maxlength: 300, trim: true, type: String },
	/** In order; a mission is in a pool once. */
	entries: {
		default: [],
		type: [
			new Schema(
				{
					map: { maxlength: 63, required: true, trim: true, type: String },
					mission: { maxlength: 63, required: true, trim: true, type: String },
					on: { required: true, type: Boolean },
					/** How often the random pick takes it, against the others. */
					weight: { default: 1, max: 10, min: 1, required: true, type: Number },
				},
				{ _id: false }
			),
		],
	},
	name: { maxlength: 60, required: true, trim: true, type: String },
};

/* -------------------------------------------------------------------------- */
/* MissionPool                                                                 */
/* -------------------------------------------------------------------------- */
const missionPoolSchema = new Schema(
	{
		...content,
		/** The pool of every server; at most one has this. */
		forAll: { default: false, required: true, type: Boolean },
		/** Goes up by one with every save; an edit of an older one is refused. */
		revision: { default: 1, min: 1, required: true, type: Number },
		/** Servers with this pool on top of the one of their template. */
		serverIds: { default: [], type: [{ ref: "GameServer", type: ObjectId }] },
		/** Server templates with this pool on top of the one for all. */
		templateIds: {
			default: [],
			type: [{ ref: "ServerTemplate", type: ObjectId }],
		},
	},
	{ collection: "server_mission_pools", timestamps: true, versionKey: false }
);
missionPoolSchema.index({ name: 1 }, { collation: ANY_CASE, unique: true });
// One pool for all, and one at most per template and per server. The filters
// leave pools without a target out: an empty list would count as a value.
missionPoolSchema.index(
	{ forAll: 1 },
	{ partialFilterExpression: { forAll: true }, unique: true }
);
missionPoolSchema.index(
	{ templateIds: 1 },
	{
		partialFilterExpression: { "templateIds.0": { $exists: true } },
		unique: true,
	}
);
missionPoolSchema.index(
	{ serverIds: 1 },
	{
		partialFilterExpression: { "serverIds.0": { $exists: true } },
		unique: true,
	}
);

export const MissionPoolModel = defineModel("MissionPool", missionPoolSchema);
export type MissionPool = InferSchemaType<typeof missionPoolSchema>;

/* -------------------------------------------------------------------------- */
/* MissionPoolVersion - every saved version, so a save can be undone.          */
/* -------------------------------------------------------------------------- */
const missionPoolVersionSchema = new Schema(
	{
		...content,
		/** What the save changed, in words. */
		change: { default: "", maxlength: 500, type: String },
		createdAt: { default: Date.now, type: Date },
		poolId: { ref: "MissionPool", required: true, type: ObjectId },
		revision: { min: 1, required: true, type: Number },
	},
	{ collection: "server_mission_pool_versions", versionKey: false }
);
missionPoolVersionSchema.index({ poolId: 1, revision: -1 }, { unique: true });

export const MissionPoolVersionModel = defineModel(
	"MissionPoolVersion",
	missionPoolVersionSchema
);
export type MissionPoolVersion = InferSchemaType<
	typeof missionPoolVersionSchema
>;
