// Work package: servers. The game server registry (legacy `heartbeat_nodes`):
// one row per game server, its plugin token hashes, trust tier and budgets,
// and the Alchemy server it runs on. Everything else of the package:
// ./servers.ts and ./servers-heartbeat.ts.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Legacy `heartbeat_nodes.region_id` values (server-browser sections). */
export const GAME_SERVER_REGIONS = [
	"SEA",
	"EU",
	"US",
	"BR",
	"UK",
	"AU",
	"RU",
] as const;
export type GameServerRegion = (typeof GAME_SERVER_REGIONS)[number];

/* -------------------------------------------------------------------------- */
/* GameServer — legacy `heartbeat_nodes` (server registry).                    */
/* -------------------------------------------------------------------------- */
const gameServerSchema = new Schema(
	{
		...legacyField, // id (INT) — also the "#<id>" shown in the browser
		address: { required: true, trim: true, type: String }, // serverip ("host:port")
		/**
		 * Id of the Alchemy server this row is (new; Admin → Servers → Alchemy,
		 * docs/ops/game-servers.md). Unset for servers hosted elsewhere.
		 */
		alchemyId: { trim: true, type: String },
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
					itemsDestroyed: { min: 0, type: Number },
					itemsOut: { min: 0, type: Number },
					levelUps: { min: 0, type: Number },
					luckycoinsOut: { min: 0, type: Number },
					newUsers: { min: 0, type: Number },
					p2pTransfersCents: { min: 0, type: Number },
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
		/**
		 * https ping point on this server's machine (new, docs/ops/game-servers.md
		 * §2b). The server browser times it to show each player's own ping.
		 * Empty: no ping shown. Checked with `pingUrlSchema` (@hype/contracts).
		 */
		pingUrl: { default: "", maxlength: 200, trim: true, type: String },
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
// One registry row per Alchemy server; rows hosted elsewhere have none.
gameServerSchema.index({ alchemyId: 1 }, { sparse: true, unique: true });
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
