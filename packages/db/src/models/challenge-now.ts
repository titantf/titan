// "Challenge now" (#1894): one row per player who asked for a mission or a
// contract's map (apps/server/src/services/servers/challenge-now).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const challengeNowSchema = new Schema(
	{
		/** The RCON command that changes the map; null until it is queued. */
		commandId: { default: null, type: ObjectId },
		/** Servers that did not load it, in a row. */
		failures: { default: 0, type: Number },
		/** The server kept for this player alone: the unique index below. */
		heldServerId: { default: null, ref: "GameServer", type: ObjectId },
		/** The server is let go at this time, page open or not. */
		holdUntil: { default: null, type: Date },
		joinedAt: { required: true, type: Date },
		map: { default: "", type: String },
		/** One id per server picked: a client connects once for each. */
		matchId: { default: null, type: String },
		/** Null: any mission of the map. */
		mission: { default: null, type: String },
		party: { default: 1, type: Number },
		/** The party the player leads; `party` is how many go. */
		partyId: { default: null, ref: "Party", type: ObjectId },
		/** Ping of the player in ms, by server id. */
		pings: { default: () => ({}), type: Schema.Types.Mixed },
		/** The place is kept until then; set once the server is ready. */
		reservedUntil: { default: null, type: Date },
		/** Counts every step: two open pages never take the same one twice. */
		rev: { default: 0, type: Number },
		/** Last sign of an open page. */
		seenAt: { required: true, type: Date },
		sentAt: { default: null, type: Date },
		serverId: { default: null, ref: "GameServer", type: ObjectId },
		state: {
			default: "waiting",
			enum: ["waiting", "changing", "ready"],
			type: String,
		},
		steamId: { required: true, type: String },
		target: { required: true, type: Schema.Types.Mixed },
		title: { required: true, type: String },
		/** Servers to leave alone for a while: somebody joined, or it failed. */
		tried: {
			default: [],
			type: [
				new Schema(
					{
						serverId: { required: true, type: String },
						until: { required: true, type: Date },
					},
					{ _id: false }
				),
			],
		},
		userId: { ref: "User", required: true, type: ObjectId },
		/** What they want to play by it, an `interestedKey` (#2202). */
		wants: { default: null, type: String },
	},
	{ collection: "challenge_now", minimize: false, timestamps: false }
);
challengeNowSchema.index({ userId: 1 }, { unique: true });
// One server is never kept for two players.
challengeNowSchema.index(
	{ heldServerId: 1 },
	{
		partialFilterExpression: { heldServerId: { $type: "objectId" } },
		unique: true,
	}
);
// The page has been closed for ten minutes: the request is over.
challengeNowSchema.index({ seenAt: 1 }, { expireAfterSeconds: 600 });

export const ChallengeNowModel = defineModel(
	"ChallengeNow",
	challengeNowSchema
);
export type ChallengeNow = InferSchemaType<typeof challengeNowSchema>;
