// Work package: servers
//
// RCON, commands, maps, news/updates, connects. The game server registry:
// ./servers-registry.ts; heartbeat snapshots and players: ./servers-heartbeat.ts.
// Legacy MySQL tables: heartbeat_nodes, heartbeat_ping, heartbeat_players,
// heartbeat_seed, rcon, connect, disconnect, mostactive, server_stat, newmaps,
// news, updates, commands. New: map requests, servers config.
//
// SteamIDs: legacy columns hold Steam3 ("[U:1:x]", mostactive: Steam2) and are
// stored here as SteamID64 strings (`steamId`) + an optional `userId` ref.
// Legacy unix timestamps (INT) become `Date`.
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Seed requests and RCON commands are kept 30 days (staff logs), then purged by TTL. */
export const EPHEMERAL_RETENTION_SECONDS = 30 * 86_400;

/* -------------------------------------------------------------------------- */
/* HeartbeatSeed — legacy `heartbeat_seed` ("looking for players" requests).   */
/* -------------------------------------------------------------------------- */
const heartbeatSeedSchema = new Schema(
	{
		...legacyField, // id
		broadcasted: { default: false, type: Boolean }, // broadcasted
		broadcastedAt: { type: Date }, // new
		createdAt: { default: Date.now, type: Date }, // time
		serverId: { ref: "GameServer", required: true, type: ObjectId }, // server_id
		steamId: { required: true, type: String }, // steamid (requester)
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "heartbeat_seeds", versionKey: false }
);
heartbeatSeedSchema.plugin(legacyPlugin);
heartbeatSeedSchema.index({ broadcasted: 1, createdAt: 1 });
heartbeatSeedSchema.index(
	{ createdAt: -1 },
	{ expireAfterSeconds: EPHEMERAL_RETENTION_SECONDS }
);

export const HeartbeatSeedModel = defineModel(
	"HeartbeatSeed",
	heartbeatSeedSchema
);
export type HeartbeatSeed = InferSchemaType<typeof heartbeatSeedSchema>;

/* -------------------------------------------------------------------------- */
/* RconCommand — legacy `rcon` (command queue polled by the game plugin).      */
/* -------------------------------------------------------------------------- */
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

/* -------------------------------------------------------------------------- */
/* ServerConnect / ServerDisconnect — legacy `connect` / `disconnect` logs.    */
/* -------------------------------------------------------------------------- */
const serverConnectSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		/** Got into the game before leaving; missing: not recorded (#2091). */
		entered: { type: Boolean },
		ip: { default: "", type: String }, // ip (server address)
		/** Had the Titan launcher at the join; missing: not recorded (#2091). */
		launcher: { type: Boolean },
		/** Seconds from connecting to being in the game (#2091). */
		loadSeconds: { min: 0, type: Number },
		map: { default: "", type: String }, // map
		server: { default: "", type: String }, // server (hostname)
		serverId: { ref: "GameServer", type: ObjectId }, // new
		sessionId: { type: String }, // new (#2091)
		steamId: { required: true, type: String }, // steamid (Steam3 → 64)
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "server_connects", versionKey: false }
);
serverConnectSchema.plugin(legacyPlugin);
// Recent-first lists sort {createdAt, _id}: the index ends in _id too.
serverConnectSchema.index({ createdAt: -1, _id: -1 });
serverConnectSchema.index({ steamId: 1, createdAt: -1 });
// Joins per map (/api/maps): steamId makes the map page read only the index.
serverConnectSchema.index({ map: 1, createdAt: -1, steamId: 1 });

export const ServerConnectModel = defineModel(
	"ServerConnect",
	serverConnectSchema
);
export type ServerConnect = InferSchemaType<typeof serverConnectSchema>;

const serverDisconnectSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		hostname: { default: "", type: String }, // hostname
		ip: { default: "", type: String }, // ip (server address)
		map: { default: "", type: String }, // map
		name: { default: "", type: String }, // name (player name at the time)
		reason: { default: "", type: String }, // reason
		server: { default: "", type: String }, // server
		serverId: { ref: "GameServer", type: ObjectId }, // new
		sessionTime: { default: 0, min: 0, type: Number }, // sessiontime (seconds)
		steamId: { required: true, type: String }, // steamid (Steam3 → 64)
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "server_disconnects", versionKey: false }
);
serverDisconnectSchema.plugin(legacyPlugin);
// The newest-first page sorts {createdAt: -1, _id: -1}: both must be here.
serverDisconnectSchema.index({ createdAt: -1, _id: -1 });
serverDisconnectSchema.index({ steamId: 1, createdAt: -1 });
serverDisconnectSchema.index({ ip: 1, createdAt: -1 });

export const ServerDisconnectModel = defineModel(
	"ServerDisconnect",
	serverDisconnectSchema
);
export type ServerDisconnect = InferSchemaType<typeof serverDisconnectSchema>;

/* -------------------------------------------------------------------------- */
/* ServerPlaytime — legacy `mostactive` (SourceMod "mostactive" plugin).       */
/* -------------------------------------------------------------------------- */
const serverPlaytimeSchema = new Schema(
	{
		...legacyField, // steamid (no numeric PK; the Steam2 id is the key)
		blu: { default: 0, min: 0, type: Number }, // timeCT (seconds on BLU)
		red: { default: 0, min: 0, type: Number }, // timeTT (seconds on RED)
		spectator: { default: 0, min: 0, type: Number }, // timeSPE (seconds spectating)
		steamId: { required: true, type: String }, // steamid (Steam2 → 64)
		total: { default: 0, min: 0, type: Number }, // total (seconds)
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "server_playtimes", timestamps: true }
);
serverPlaytimeSchema.plugin(legacyPlugin);
serverPlaytimeSchema.index({ steamId: 1 }, { unique: true });
serverPlaytimeSchema.index({ total: -1 });

export const ServerPlaytimeModel = defineModel(
	"ServerPlaytime",
	serverPlaytimeSchema
);
export type ServerPlaytime = InferSchemaType<typeof serverPlaytimeSchema>;

// ServerStat and ServerStatDaily have one definition, in ./servers/server-stats.ts.
export * from "./servers/map-pools";
export * from "./servers/mission-pools";
export * from "./servers/server-configs";
export * from "./servers/server-stats";

/* -------------------------------------------------------------------------- */
/* NewMap — legacy `newmaps` (recently added maps / Maps Center).              */
/* -------------------------------------------------------------------------- */
const newMapSchema = new Schema(
	{
		addedAt: { default: Date.now, type: Date }, // date
		map: { maxlength: 128, required: true, trim: true, type: String }, // map
		thumbnailUrl: { default: "", type: String }, // new (legacy guessed from assets/images/maps)
	},
	{ collection: "new_maps", versionKey: false }
);
newMapSchema.index({ addedAt: -1, map: 1 });
newMapSchema.index({ map: 1 });

export const NewMapModel = defineModel("NewMap", newMapSchema);
export type NewMap = InferSchemaType<typeof newMapSchema>;

/* -------------------------------------------------------------------------- */
/* MapRequest — new. Legacy maps.php inserted a `support_ticket` row with      */
/* category "Map Request (<type>)"; kept as its own collection here.          */
/* -------------------------------------------------------------------------- */
export const MAP_REQUEST_TYPES = [
	"Map Addition",
	"Map Update",
	"Map Removal",
] as const;
export const MAP_REQUEST_STATUSES = [
	"open",
	"accepted",
	"rejected",
	"done",
] as const;

const mapRequestSchema = new Schema(
	{
		link: { default: "", type: String }, // map_link
		mapName: { maxlength: 128, required: true, type: String }, // map_name (ticket subject)
		reason: { maxlength: 2000, required: true, type: String }, // map_reason
		reviewedAt: { type: Date },
		reviewedBy: { ref: "User", type: ObjectId },
		reviewNote: { default: "", maxlength: 1000, type: String },
		status: { default: "open", enum: MAP_REQUEST_STATUSES, type: String },
		steamId: { required: true, type: String },
		/** Its conversation (#1629); requests from before it have none. */
		ticketId: { ref: "MapRequestThread", type: ObjectId },
		type: { enum: MAP_REQUEST_TYPES, required: true, type: String }, // map_type
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "map_requests", timestamps: true }
);
mapRequestSchema.index({ status: 1, createdAt: -1 });
mapRequestSchema.index({ ticketId: 1 }, { sparse: true });
mapRequestSchema.index({ userId: 1, createdAt: -1 });

export const MapRequestModel = defineModel("MapRequest", mapRequestSchema);
export type MapRequest = InferSchemaType<typeof mapRequestSchema>;

/* -------------------------------------------------------------------------- */
/* ServerNews — legacy `news` (in-game news feed): ./server-news.              */
/* -------------------------------------------------------------------------- */
export {
	SERVER_NEWS_MAX_LENGTH,
	type ServerNews,
	ServerNewsModel,
} from "./server-news";

export {
	GAME_VERSION_KEY,
	type GameVersion,
	GameVersionModel,
} from "./servers/game-version";

/* -------------------------------------------------------------------------- */
/* ServerCommand — legacy `commands` (in-game chat command reference).         */
/* -------------------------------------------------------------------------- */
const serverCommandSchema = new Schema(
	{
		alias: { default: "", maxlength: 256, trim: true, type: String }, // alias
		category: {
			default: "Miscellaneous",
			maxlength: 64,
			trim: true,
			type: String,
		}, // type
		command: { maxlength: 128, required: true, trim: true, type: String }, // command
		description: { default: "", maxlength: 2000, type: String }, // description (plain text)
	},
	{ collection: "server_commands", timestamps: true }
);
serverCommandSchema.index({ category: 1, command: 1 });

export const ServerCommandModel = defineModel(
	"ServerCommand",
	serverCommandSchema
);
export type ServerCommand = InferSchemaType<typeof serverCommandSchema>;

/* -------------------------------------------------------------------------- */
/* ServersConfig — new singleton: integration settings that legacy hardcoded  */
/* (Discord webhooks, role ping, FastDL base URL) and the Auto seed numbers.   */
/* -------------------------------------------------------------------------- */
export const SERVERS_CONFIG_KEY = "servers";

const serversConfigSchema = new Schema(
	{
		autoSeed: { default: null, type: Schema.Types.Mixed }, // AutoSeedRules (#1691); null = the defaults
		fastDlBaseUrl: { default: "https://zeus.titan.tf/tf/maps", type: String },
		key: { default: SERVERS_CONFIG_KEY, type: String },
		mapRequestWebhookUrl: { default: "", select: false, type: String },
		nextMapUpdateAt: { default: null, type: Date }, // the next map rotation, counted down on the Maps page (#427)
		nextMapUpdateNote: { default: "", maxlength: 140, type: String },
		// No monthly goal here: it is the real Azure cost now (titantf/titan#954).
		playerAlertAbove: { default: 0, max: 100, min: 0, type: Number }, // staff alert above this many players (#409); 0 = off
		referralClaimDays: { default: 7, max: 30, min: 1, type: Number }, // days a new player can say who invited them (#2090)
		seedRoleId: { default: "970646713448665128", type: String },
		seedWebhookUrl: { default: "", select: false, type: String },
		siteUrl: { default: "https://titan.tf", type: String },
		weeklyDrops: { default: 7, max: 21, min: 0, type: Number }, // sure item drops a week for a player who plays (#157); 0 = off
		welcomeBoost: { default: null, type: Schema.Types.Mixed }, // WelcomeBoostRules (#1716); null = the defaults
	},
	{ collection: "servers_config", timestamps: true }
);
serversConfigSchema.index({ key: 1 }, { unique: true });

export const ServersConfigModel = defineModel(
	"ServersConfig",
	serversConfigSchema
);
export type ServersConfig = InferSchemaType<typeof serversConfigSchema>;

/* -------------------------------------------------------------------------- */
/* Legacy table map (migration tooling).                                       */
/* -------------------------------------------------------------------------- */
export { serversLegacyTableMap } from "./servers/legacy-table-map";

/* -------------------------------------------------------------------------- */
/* FavoriteServer — NEW: a user's favourite game servers (+ seeding alerts).   */
/* -------------------------------------------------------------------------- */
const favoriteServerSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date },
		/** Last seeding alert sent for this (user, server) — debounce. */
		lastAlertAt: { type: Date },
		/** Push when the server starts seeding. */
		seedingAlerts: { default: true, type: Boolean },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "favorite_servers", versionKey: false }
);
favoriteServerSchema.index({ userId: 1, serverId: 1 }, { unique: true });
favoriteServerSchema.index({ serverId: 1, seedingAlerts: 1 });

export const FavoriteServerModel = defineModel(
	"FavoriteServer",
	favoriteServerSchema
);
export type FavoriteServer = InferSchemaType<typeof favoriteServerSchema>;
