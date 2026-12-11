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
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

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
		ip: { default: "", type: String }, // ip (server address)
		map: { default: "", type: String }, // map
		server: { default: "", type: String }, // server (hostname)
		serverId: { ref: "GameServer", type: ObjectId }, // new
		steamId: { required: true, type: String }, // steamid (Steam3 → 64)
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "server_connects", versionKey: false }
);
serverConnectSchema.plugin(legacyPlugin);
// Recent-first lists sort {createdAt, _id}: the index ends in _id too.
serverConnectSchema.index({ createdAt: -1, _id: -1 });
serverConnectSchema.index({ steamId: 1, createdAt: -1 });
serverConnectSchema.index({ map: 1, createdAt: -1 }); // joins per map: /api/maps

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
// GET /api/servers/disconnects sorts {createdAt: -1, _id: -1}; an index
// without the trailing _id cannot supply that order (SORT over the whole log).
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

/* -------------------------------------------------------------------------- */
/* ServerStat — legacy `server_stat` (player-count samples for charts).        */
/* -------------------------------------------------------------------------- */
/** `ip` of the network-wide aggregate row (legacy wrote 'all', older rows 'All'). */
export const SERVER_STAT_ALL = "all";

const serverStatSchema = new Schema(
	{
		bots: { default: 0, min: 0, type: Number }, // bots
		date: { required: true, type: Date }, // date
		ip: { required: true, type: String }, // ip ("host:port" or "all")
		map: { default: "", type: String }, // map
		name: { default: "", type: String }, // name ("<country> - <hostname>" or "all")
		players: { default: 0, min: 0, type: Number }, // players
		serverId: { ref: "GameServer", type: ObjectId }, // new
	},
	{ collection: "server_stats", versionKey: false }
);
// One sample per server per bucket → the sampling job is idempotent.
serverStatSchema.index({ ip: 1, date: -1 }, { unique: true });
serverStatSchema.index({ date: -1 });
serverStatSchema.index({ map: 1, date: -1 });

export const ServerStatModel = defineModel("ServerStat", serverStatSchema);
export type ServerStat = InferSchemaType<typeof serverStatSchema>;

/* -------------------------------------------------------------------------- */
/* ServerStatDaily — new: per-day peak rollup of `server_stat` (UTC days).     */
/* -------------------------------------------------------------------------- */
const serverStatDailySchema = new Schema(
	{
		/** UTC day, "YYYY-MM-DD". */
		day: { required: true, type: String },
		ip: { required: true, type: String },
		/** MAX(players - bots) over the day's samples (may be < 0 on bad rows). */
		peak: { default: 0, type: Number },
	},
	{ collection: "server_stat_daily", versionKey: false }
);
serverStatDailySchema.index({ ip: 1, day: 1 }, { unique: true });

export const ServerStatDailyModel = defineModel(
	"ServerStatDaily",
	serverStatDailySchema
);
export type ServerStatDaily = InferSchemaType<typeof serverStatDailySchema>;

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
		type: { enum: MAP_REQUEST_TYPES, required: true, type: String }, // map_type
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "map_requests", timestamps: true }
);
mapRequestSchema.index({ status: 1, createdAt: -1 });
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

/* -------------------------------------------------------------------------- */
/* GameVersion — legacy `updates` (singleton id=1: plugin build to deploy).    */
/* -------------------------------------------------------------------------- */
export const GAME_VERSION_KEY = "current";

const gameVersionSchema = new Schema(
	{
		...legacyField, // id (always 1)
		build: { default: 0, min: 0, type: Number }, // build
		buildName: { default: "", type: String }, // build_name
		commit: { default: "", type: String }, // commit
		key: { default: GAME_VERSION_KEY, type: String }, // new: singleton key
		major: { default: 0, min: 0, type: Number }, // major
		minor: { default: 0, min: 0, type: Number }, // minor
		required: { default: false, type: Boolean }, // required (true = forced update)
		revision: { default: 0, min: 0, type: Number }, // revision
		updatedBy: { ref: "User", type: ObjectId }, // new
	},
	{ collection: "game_versions", timestamps: true }
);
gameVersionSchema.plugin(legacyPlugin);
gameVersionSchema.index({ key: 1 }, { unique: true });

export const GameVersionModel = defineModel("GameVersion", gameVersionSchema);
export type GameVersion = InferSchemaType<typeof gameVersionSchema>;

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
/* (Discord webhooks, role ping, monthly cost goal, FastDL base URL).          */
/* -------------------------------------------------------------------------- */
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

/* -------------------------------------------------------------------------- */
/* Legacy table map (migration tooling).                                       */
/* -------------------------------------------------------------------------- */
export const serversLegacyTableMap = {
	commands: {
		collection: "server_commands",
		fields: {
			alias: "alias",
			command: "command",
			description: "description", // stored unescaped (legacy stored \' \" \r\n escapes)
			type: "category",
		},
		model: "ServerCommand",
		refs: {},
	},
	connect: {
		collection: "server_connects",
		fields: {
			date: "createdAt",
			id: "legacyId",
			ip: "ip",
			map: "map",
			server: "server",
			steamid: "steamId", // Steam3 → SteamID64; userId resolved via Profile.steamId
		},
		model: "ServerConnect",
		refs: { steamid: "User" },
	},
	disconnect: {
		collection: "server_disconnects",
		fields: {
			date: "createdAt",
			hostname: "hostname",
			id: "legacyId",
			ip: "ip",
			map: "map",
			name: "name",
			reason: "reason",
			server: "server",
			sessiontime: "sessionTime",
			steamid: "steamId", // Steam3 → SteamID64
		},
		model: "ServerDisconnect",
		refs: { steamid: "User" },
	},
	heartbeat_nodes: {
		collection: "game_servers",
		fields: {
			alias: "alias",
			country_id: "countryId",
			featured: "featured",
			flag_id: "flagId",
			host: "host",
			id: "legacyId",
			locked: "locked",
			node_id: "nodeId",
			region_id: "region",
			serverip: "address",
			tags: "tags", // csv → string[]
		},
		model: "GameServer",
		refs: {},
	},
	heartbeat_ping: {
		collection: "heartbeat_pings",
		fields: {
			bots: "bots",
			connecting: "connecting",
			current_wave: "currentWave",
			game_version: "gameVersion",
			hostname: "hostname",
			id: "legacyId",
			locked: "locked",
			map: "map",
			mission: "mission",
			players: "players",
			plugin_version: "pluginVersion",
			server_id: "serverId",
			slots: "slots",
			sm_version: "smVersion",
			status: "status",
			time: "time",
			total_waves: "totalWaves",
		},
		model: "HeartbeatPing",
		refs: { server_id: "GameServer" },
	},
	heartbeat_players: {
		collection: "heartbeat_players",
		fields: {
			class: "class",
			ping_id: "pingId",
			sessiontime: "sessionTime",
			steamid: "steamId", // Steam3 → SteamID64
			team: "team",
		},
		model: "HeartbeatPlayer",
		refs: { ping_id: "HeartbeatPing", steamid: "User" },
	},
	heartbeat_seed: {
		collection: "heartbeat_seeds",
		fields: {
			broadcasted: "broadcasted",
			id: "legacyId",
			server_id: "serverId",
			steamid: "steamId", // Steam3 → SteamID64
			time: "createdAt",
		},
		model: "HeartbeatSeed",
		refs: { server_id: "GameServer", steamid: "User" },
	},
	mostactive: {
		collection: "server_playtimes",
		fields: {
			steamid: "steamId", // Steam2 "STEAM_0:x:y" → SteamID64 (original string kept as legacyId)
			timeCT: "blu",
			timeSPE: "spectator",
			timeTT: "red",
			total: "total",
		},
		model: "ServerPlaytime",
		refs: { steamid: "User" },
	},
	newmaps: {
		collection: "new_maps",
		fields: { date: "addedAt", map: "map" },
		model: "NewMap",
		refs: {},
	},
	news: {
		collection: "server_news",
		fields: {
			date: "startsAt",
			description: "body", // html-entity decoded to plain text
			expire: "endsAt",
			id: "legacyId",
			link: "link",
			message: "title",
		},
		model: "ServerNews",
		refs: {},
	},
	rcon: {
		collection: "rcon_commands",
		fields: {
			command: "command",
			date: "createdAt",
			id: "legacyId",
			issued: "issued",
			issuer: "issuerSteamId", // Steam3 → SteamID64; literal 'website_job' → issuerJob
			response: "response",
			server_id: "serverId",
		},
		model: "RconCommand",
		refs: { issuer: "User", server_id: "GameServer" },
	},
	server_stat: {
		collection: "server_stats",
		fields: {
			bots: "bots",
			date: "date",
			ip: "ip", // 'All' / 'all' → "all"
			map: "map",
			name: "name",
			players: "players",
		},
		model: "ServerStat",
		refs: {},
	},
	updates: {
		collection: "game_versions",
		fields: {
			build: "build",
			build_name: "buildName",
			commit: "commit",
			id: "legacyId",
			major: "major",
			minor: "minor",
			required: "required",
			revision: "revision",
		},
		model: "GameVersion",
		refs: {},
	},
} as const;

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
