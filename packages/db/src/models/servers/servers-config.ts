// ServersConfig: new singleton holding the integration settings that legacy
// hardcoded (Discord webhooks, role ping, monthly cost goal, FastDL base URL).
import { type InferSchemaType, Schema } from "mongoose";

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
		// The next map rotation update the Maps page counts down to (#427).
		nextMapUpdateAt: { default: null, type: Date },
		nextMapUpdateNote: { default: "", maxlength: 140, type: String },
		// monthlyGoal / monthlyGoalCurrency (the hand-typed S$200 cost goal) were
		// removed: the goal is the real Azure cost now (titantf/titan#954).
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
