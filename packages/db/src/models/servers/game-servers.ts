// GameServer: legacy `heartbeat_nodes` (server registry), plus the game API v1
// token, trust tier and value-flow budgets of each server.
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../../lib/legacy";
import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

/**
 * Server-browser regions (the legacy `heartbeat_nodes.region_id` values, plus
 * HK for the Hong Kong machines, which are not Southeast Asia).
 */
export const GAME_SERVER_REGIONS = [
	"SEA",
	"HK",
	"EU",
	"US",
	"BR",
	"UK",
	"AU",
	"RU",
] as const;
export type GameServerRegion = (typeof GAME_SERVER_REGIONS)[number];

const gameServerSchema = new Schema(
	{
		...legacyField, // id (INT) - also the "#<id>" shown in the browser
		address: { required: true, trim: true, type: String }, // serverip ("host:port")
		alias: { default: "", trim: true, type: String }, // alias (steam://connect target)
		/** sha256(hex) of the game-server API token (Bearer) used by the plugin. Never returned. */
		apiKeyHash: { select: false, type: String },
		/**
		 * Game API v1 value-flow budgets per hour (docs/game/ARCHITECTURE.md §9.2).
		 * Unset fields fall back to the trust tier's defaults.
		 */
		budgets: {
			default: () => ({}),
			type: new Schema(
				{
					battlepassXpOut: { min: 0, type: Number },
					creditsOutCents: { min: 0, type: Number },
					creditsSpentCents: { min: 0, type: Number },
					gemsOut: { min: 0, type: Number },
					gemsSpent: { min: 0, type: Number },
					itemsDestroyed: { min: 0, type: Number },
					itemsOut: { min: 0, type: Number },
					levelUps: { min: 0, type: Number },
					luckycoinsOut: { min: 0, type: Number },
					newUsers: { min: 0, type: Number },
					p2pTransfersCents: { min: 0, type: Number },
					storeSpentCents: { min: 0, type: Number },
					tokensOut: { min: 0, type: Number },
					xpOut: { min: 0, type: Number },
				},
				{ _id: false }
			),
		},
		/** Game API v1 event classes this token may emit (empty = the trust tier's defaults). */
		capabilities: { default: undefined, type: [String] },
		/** `dev` servers only accept these SteamID64s (§9.2). */
		devSteamIds: { default: [], type: [String] },
		countryId: { default: "", trim: true, type: String }, // country_id (SG, FR, DE, FI, NY, VA, ...)
		enabled: { default: true, type: Boolean }, // new: hide from browser without deleting
		featured: { default: false, type: Boolean }, // featured
		flagId: { default: "", trim: true, type: String }, // flag_id (flag image code, e.g. "sg")
		host: { default: "", trim: true, type: String }, // host (hosting provider)
		/** Denormalised from the latest ping (dead servers show "Last heartbeat"). */
		lastHeartbeatAt: { type: Date },
		lastPingId: { ref: "HeartbeatPing", type: ObjectId },
		locked: { default: false, type: Boolean }, // locked (password protected)
		nodeId: { default: "", trim: true, type: String }, // node_id
		/** Previous token hash, accepted until `previousKeyExpiresAt` (rotation grace, §9.1). */
		previousApiKeyHash: { select: false, type: String },
		previousKeyExpiresAt: { type: Date },
		region: { default: "SEA", trim: true, type: String }, // region_id (see GAME_SERVER_REGIONS)
		/** Set when the game API suspended the token (budget breach) or an admin did; every request gets 403 SUSPENDED. */
		suspendedAt: { default: null, type: Date },
		suspendReason: { default: "", type: String },
		tags: { default: [], type: [String] }, // tags (csv → array: new, highperformance, machineattacks, mvm, afk)
		/** Game API v1 trust tier (§9.2): official | community | dev. New registrations are community. */
		trust: {
			default: "community",
			enum: ["official", "community", "dev"],
			type: String,
		},
	},
	{ collection: "game_servers", timestamps: true }
);
gameServerSchema.plugin(legacyPlugin);
gameServerSchema.index({ address: 1 }, { unique: true });
gameServerSchema.index(
	{ apiKeyHash: 1 },
	{
		partialFilterExpression: { apiKeyHash: { $gt: "" } },
		unique: true,
	}
);
gameServerSchema.index(
	{ previousApiKeyHash: 1 },
	{
		partialFilterExpression: { previousApiKeyHash: { $type: "string" } },
		unique: true,
	}
);
gameServerSchema.index({ enabled: 1, region: 1 });

export const GameServerModel = defineModel("GameServer", gameServerSchema);
export type GameServer = InferSchemaType<typeof gameServerSchema>;
