// Work package: market. Trade bans (#1695, new, no legacy table).
//
// One row per trade ban. It is in force until `expiresAt` (null: no end) or
// until staff lift it (`liftedAt`), so nothing has to run when it ends. The
// player may appeal it once; the appeal is part of the row. Limits and texts
// live in `@hype/contracts/trade-bans`. Written only by
// apps/server/src/services/admin/trade-bans.ts, read by the check every move
// between two accounts asks (apps/server/src/services/core/trade-bans.ts).
import {
	TRADE_BAN_APPEAL_STATUSES,
	TRADE_BAN_LIMITS,
} from "@hype/contracts/trade-bans";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const appealSchema = new Schema(
	{
		answer: {
			default: null,
			maxlength: TRADE_BAN_LIMITS.maxAnswer,
			type: String,
		},
		decidedAt: { default: null, type: Date },
		decidedById: { default: null, ref: "User", type: ObjectId },
		message: {
			maxlength: TRADE_BAN_LIMITS.maxMessage,
			required: true,
			type: String,
		},
		sentAt: { required: true, type: Date },
		status: {
			default: "open",
			enum: TRADE_BAN_APPEAL_STATUSES,
			required: true,
			type: String,
		},
	},
	{ _id: false }
);

const tradeBanSchema = new Schema(
	{
		appeal: { default: null, type: appealSchema },
		createdAt: { required: true, type: Date },
		/** Null: no end. */
		expiresAt: { default: null, type: Date },
		issuedById: { ref: "User", required: true, type: ObjectId },
		liftedAt: { default: null, type: Date },
		liftedById: { default: null, ref: "User", type: ObjectId },
		liftReason: {
			default: null,
			maxlength: TRADE_BAN_LIMITS.maxAnswer,
			type: String,
		},
		reason: {
			maxlength: TRADE_BAN_LIMITS.maxReason,
			required: true,
			type: String,
		},
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "trade_bans" }
);
tradeBanSchema.index({ userId: 1, createdAt: -1 });
tradeBanSchema.index({ createdAt: -1 });
// The bans of a player who deleted their account and came back.
tradeBanSchema.index({ steamId: 1 });
// The few appeals that wait for an answer (the staff queue and its count).
tradeBanSchema.index(
	{ "appeal.status": 1, createdAt: -1 },
	{ partialFilterExpression: { "appeal.status": "open" } }
);

export const TradeBanModel = defineModel("TradeBan", tradeBanSchema);
export type TradeBanDoc = InferSchemaType<typeof tradeBanSchema>;
