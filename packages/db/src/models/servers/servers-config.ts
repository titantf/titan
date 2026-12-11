// ServersConfig: new singleton holding the integration settings that legacy
// hardcoded (Discord webhooks, role ping, monthly cost goal, FastDL base URL).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../../lib/model";

export const SERVERS_CONFIG_KEY = "servers";

const serversConfigSchema = new Schema(
	{
		fastDlBaseUrl: {
			default: "https://zeus.titan.tf/tf/maps",
			type: String,
		},
		key: { default: SERVERS_CONFIG_KEY, type: String },
		mapRequestWebhookUrl: { default: "", select: false, type: String },
		/** Monthly server-cost goal shown on /servers (legacy: 200 SGD). */
		monthlyGoal: { default: 200, min: 0, type: Number },
		monthlyGoalCurrency: { default: "SGD", type: String },
		patchWebhookUrl: { default: "", select: false, type: String },
		seedRoleId: { default: "970646713448665128", type: String },
		seedWebhookUrl: { default: "", select: false, type: String },
		siteUrl: { default: "https://titan.tf", type: String },
	},
	{ collection: "servers_config", timestamps: true }
);
serversConfigSchema.index({ key: 1 }, { unique: true });

export const ServersConfigModel = defineModel(
	"ServersConfig",
	serversConfigSchema
);
export type ServersConfig = InferSchemaType<typeof serversConfigSchema>;
