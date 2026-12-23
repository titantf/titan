import { Schema } from "mongoose";

import { lookItemSchema } from "./game-players-chat";

const { ObjectId } = Schema.Types;

/**
 * Whose head a Bounty Head copy is (#52), frozen at the kill: the victim's
 * class, team and worn cosmetics, every bounty the kill collected, when and on
 * which server. A head never leaves its owner (services/medals/locked.ts), so
 * this is not in ITEM_COPY_FIELDS or BANK_COPY_FIELDS.
 */
export const itemBountyHeadSchema = new Schema(
	{
		amountCents: { min: 0, required: true, type: Number },
		claimedAt: { required: true, type: Date },
		/** GameBounty.claimEventId of the kill: one head per claim, ever. */
		claimEventId: { required: true, type: String },
		class: { required: true, type: String },
		items: { default: [], type: [lookItemSchema] },
		serverId: { ref: "GameServer", type: ObjectId },
		serverName: { type: String },
		team: { enum: ["red", "blu"], required: true, type: String },
		victimName: { default: "", type: String },
		victimSteamId: { required: true, type: String },
	},
	{ _id: false }
);
