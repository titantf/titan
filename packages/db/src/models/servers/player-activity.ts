// Player activity on the game servers: legacy `connect` / `disconnect` logs
// and `mostactive` (time played per team).
//
// SteamIDs: legacy columns hold Steam3 ("[U:1:x]", mostactive: Steam2) and are
// stored here as SteamID64 strings (`steamId`) + an optional `userId` ref.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../../lib/legacy";
import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* ServerConnect / ServerDisconnect - legacy `connect` / `disconnect` logs.    */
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
/* ServerPlaytime - legacy `mostactive` (SourceMod "mostactive" plugin).       */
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
