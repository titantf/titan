// Game domain models: store — owned by the store game domain
// (docs/game/ARCHITECTURE.md §15.2). Wiring in ./index.ts is pre-done.
//
// - GameStoreRefund: one row per refunded `store.consume` (the unique
//   `consumeEventId` makes `store.consume.undelivered` refund at most once, even
//   when two different undelivered events race).
// - CheatCode / CheatCodeLock: cheat code activations (`store.use` kind
//   `cheatCode`) and the per-server / per-player activation lock.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const gameStoreRefundSchema = new Schema(
	{
		/** `<installId>:<seq>` of the refunded `store.consume`. */
		consumeEventId: { required: true, type: String },
		/** InventoryItem granted back. */
		inventoryId: { required: true, type: ObjectId },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		reason: { default: "", type: String },
		/** `<installId>:<seq>` of the `store.consume.undelivered` that refunded it. */
		refundEventId: { required: true, type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "game_store_refunds", timestamps: true }
);
gameStoreRefundSchema.index({ consumeEventId: 1 }, { unique: true });
gameStoreRefundSchema.index({ userId: 1, createdAt: -1 });

export const GameStoreRefundModel = defineModel(
	"GameStoreRefund",
	gameStoreRefundSchema
);
export type GameStoreRefund = InferSchemaType<typeof gameStoreRefundSchema>;

/* -------------------------------------------------------------------------- */
/* CheatCode: one activation of a cheat code (`store.use` kind `cheatCode`,   */
/* legacy table `cheatcode`: steamid, type, start, duration, shared). A       */
/* personal code used again while active extends its row; a shared code      */
/* belongs to the server it was used on. Rows are kept one day after they     */
/* end (the 600 s shared cooldown reads the last one), then TTL-deleted.      */
/* -------------------------------------------------------------------------- */
export const CHEAT_CODE_RETENTION_SECONDS = 86_400;

const cheatCodeSchema = new Schema(
	{
		/** `<installId>:<seq>` of the `store.use` that started it. */
		eventId: { required: true, type: String },
		/** End of the effect; TTL deletes the row a day later. */
		expiresAt: { required: true, type: Date },
		/** Catalogue key (`CHEAT_CODES`, lower case). */
		key: { lowercase: true, required: true, trim: true, type: String },
		kind: { enum: ["personal", "shared"], required: true, type: String },
		/** Player name when it was used (shown for shared codes). */
		name: { default: "", type: String },
		/** Total seconds granted (grows when a personal code is extended). */
		seconds: { min: 1, required: true, type: Number },
		/** Server it was used on (the owner of a shared code). */
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		startedAt: { required: true, type: Date },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "game_cheat_codes", timestamps: true }
);
// Active personal codes of a player (snapshot section `cheats`, extend lookup).
cheatCodeSchema.index({ userId: 1, kind: 1, expiresAt: -1 });
// Active / last shared code of a server (server section `cheats`, cooldown).
cheatCodeSchema.index({ serverId: 1, kind: 1, expiresAt: -1 });
cheatCodeSchema.index({ eventId: 1 }, { unique: true });
cheatCodeSchema.index(
	{ expiresAt: 1 },
	{ expireAfterSeconds: CHEAT_CODE_RETENTION_SECONDS }
);

export const CheatCodeModel = defineModel("CheatCode", cheatCodeSchema);
export type CheatCode = InferSchemaType<typeof cheatCodeSchema>;

/* -------------------------------------------------------------------------- */
/* CheatCodeLock: one row per lock key (`server:<id>`, `user:<id>`). The      */
/* activation bumps it first, so two concurrent activations for the same     */
/* server or player write the same row and one of them retries (WriteConflict)*/
/* and then sees the other's code.                                            */
/* -------------------------------------------------------------------------- */
const cheatCodeLockSchema = new Schema(
	{
		key: { required: true, type: String },
		n: { default: 0, type: Number },
	},
	{ collection: "game_cheat_code_locks", timestamps: true }
);
cheatCodeLockSchema.index({ key: 1 }, { unique: true });
cheatCodeLockSchema.index(
	{ updatedAt: 1 },
	{ expireAfterSeconds: CHEAT_CODE_RETENTION_SECONDS }
);

export const CheatCodeLockModel = defineModel(
	"CheatCodeLock",
	cheatCodeLockSchema
);
export type CheatCodeLock = InferSchemaType<typeof cheatCodeLockSchema>;
