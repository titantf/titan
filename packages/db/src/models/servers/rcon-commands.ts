// RconCommand: legacy `rcon` (command queue polled by the game plugin).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../../lib/legacy";
import { defineModel } from "../../lib/model";
import { EPHEMERAL_RETENTION_SECONDS } from "./retention";

const { ObjectId } = Schema.Types;

const rconCommandSchema = new Schema(
	{
		...legacyField, // id
		command: { maxlength: 2000, required: true, type: String }, // command
		createdAt: { default: Date.now, type: Date }, // date
		issued: { default: false, type: Boolean }, // issued (picked up / executed)
		issuedAt: { type: Date }, // new
		/** "website_job" (or another job name) for automated commands; hidden from the staff list. */
		// alias "issuer": other packages queue jobs with { issuer: "website_job" } (legacy column name)
		issuerJob: { alias: "issuer", type: String }, // issuer when not a steamid
		issuerSteamId: { type: String }, // issuer (Steam3 → 64)
		issuerUserId: { ref: "User", type: ObjectId },
		response: { default: null, type: String }, // response (null = "No response.")
		serverId: { ref: "GameServer", required: true, type: ObjectId }, // server_id
	},
	{ collection: "rcon_commands", versionKey: false }
);
rconCommandSchema.plugin(legacyPlugin);
rconCommandSchema.index({ serverId: 1, issued: 1, createdAt: 1 });
rconCommandSchema.index(
	{ createdAt: -1 },
	{ expireAfterSeconds: EPHEMERAL_RETENTION_SECONDS }
);

export const RconCommandModel = defineModel("RconCommand", rconCommandSchema);
export type RconCommand = InferSchemaType<typeof rconCommandSchema>;
