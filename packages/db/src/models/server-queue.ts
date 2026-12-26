// The server queue (#510): one row per player who waits for a server or has a
// place kept on one (apps/server/src/services/servers/queue).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const serverQueueSchema = new Schema(
	{
		joinedAt: { required: true, type: Date },
		/** One id for everybody matched together; null while waiting. */
		matchId: { default: null, type: String },
		/** The party the player waits with, and its leader's SteamID64. */
		partyId: { default: null, ref: "Party", type: ObjectId },
		partyLeader: { default: null, type: String },
		reservedUntil: { default: null, type: Date },
		/** Last sign of an open page. */
		seenAt: { required: true, type: Date },
		/** The server of the match. */
		serverId: { default: null, ref: "GameServer", type: ObjectId },
		serverIds: [{ ref: "GameServer", type: ObjectId }],
		steamId: { required: true, type: String },
		/** What they wait for, an `interestedKey`; null: servers they picked. */
		target: { default: null, type: String },
		title: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "server_queue", timestamps: false }
);
serverQueueSchema.index({ userId: 1 }, { unique: true });
// The page has been closed for ten minutes: out of the queue.
serverQueueSchema.index({ seenAt: 1 }, { expireAfterSeconds: 600 });

export const ServerQueueModel = defineModel("ServerQueue", serverQueueSchema);
export type ServerQueue = InferSchemaType<typeof serverQueueSchema>;

/** One document every matching writes, so two never hand out the same seat. */
const serverQueueLockSchema = new Schema(
	{
		key: { required: true, type: String },
		version: { default: 0, type: Number },
	},
	{ collection: "server_queue_locks", versionKey: false }
);
serverQueueLockSchema.index({ key: 1 }, { unique: true });

export const ServerQueueLockModel = defineModel(
	"ServerQueueLock",
	serverQueueLockSchema
);
