// Game domain models: economy — owned by the economy game domain
// (docs/game/ARCHITECTURE.md §15.2). Wiring in ./index.ts is pre-done.
//
// - GameOdditySpawn: legacy `law_spawn` (per-map end-game oddity collectibles),
//   served by `GET /api/game/v1/supply/oddities?map=`.
// - GameSupplyRoll: server-side roll tickets for supply faucets
//   (`GET /api/game/v1/supply/faucet`); `economy.loot {kind:"faucet"}` claims
//   them once per player. TTL on `expiresAt`.
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { indexXpEntrySchema } from "./ledger-indexes";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* GameOdditySpawn — legacy `law_spawn`.                                       */
/* -------------------------------------------------------------------------- */
const gameOdditySpawnSchema = new Schema(
	{
		...legacyField, // id
		/** Substring of the map name (legacy `StrContains(currentMap, map)`). */
		map: { required: true, trim: true, type: String }, // map
		model: { required: true, trim: true, type: String }, // model (.mdl path)
		x: { required: true, type: Number }, // pos1
		y: { required: true, type: Number }, // pos2
		z: { required: true, type: Number }, // pos3
	},
	{ collection: "game_oddity_spawns", timestamps: true }
);
gameOdditySpawnSchema.plugin(legacyPlugin);
gameOdditySpawnSchema.index({ map: 1 });

export const GameOdditySpawnModel = defineModel(
	"GameOdditySpawn",
	gameOdditySpawnSchema
);
export type GameOdditySpawn = InferSchemaType<typeof gameOdditySpawnSchema>;

/* -------------------------------------------------------------------------- */
/* GameSupplyRoll — faucet roll tickets.                                       */
/* -------------------------------------------------------------------------- */
const gameSupplyRollSchema = new Schema(
	{
		/** Steam ids that claimed the ticket (each at most once). */
		claims: { default: [], type: [String] },
		/** TTL: the ticket (and the faucet in game) expires after this. */
		expiresAt: { required: true, type: Date },
		kind: { enum: ["faucet"], required: true, type: String },
		/** First claimer with role `looter` (special faucets pay them 2×). */
		looterSteamId: { default: null, type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		/** Index into FAUCET_TIERS (@hype/game-contract). */
		tier: { max: 7, min: 0, required: true, type: Number },
	},
	{ collection: "game_supply_rolls", timestamps: true }
);
gameSupplyRollSchema.index({ serverId: 1, createdAt: -1 });
gameSupplyRollSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GameSupplyRollModel = defineModel(
	"GameSupplyRoll",
	gameSupplyRollSchema
);
export type GameSupplyRoll = InferSchemaType<typeof gameSupplyRollSchema>;

/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling).                       */
/* -------------------------------------------------------------------------- */
export const gameEconomyLegacyTableMap = {
	law_spawn: {
		collection: "game_oddity_spawns",
		fields: {
			id: "legacyId",
			map: "map",
			model: "model",
			pos1: "x",
			pos2: "y",
			pos3: "z",
		},
		model: "GameOdditySpawn",
		refs: {},
	},
} as const;

/* -------------------------------------------------------------------------- */
/* XpDay: XP earned per player per UTC day (the profile activity graph).       */
/* Written by `recordXpDay` (services/core/xp-day.ts) in the same transaction  */
/* as every `Profile.score` increase: the game reward kernel, EXP packs and    */
/* the collection book. There is no history from before it shipped.            */
/* -------------------------------------------------------------------------- */
const xpDaySchema = new Schema(
	{
		/** "YYYY-MM-DD" (UTC). */
		date: { required: true, type: String },
		/** The part of `xp` earned in game (reward kernel only): what title races rank by, since packs and the book can be bought. */
		gameXp: { default: 0, min: 0, type: Number },
		steamId: { required: true, type: String },
		xp: { default: 0, min: 0, type: Number },
	},
	{ collection: "xp_days", versionKey: false }
);
xpDaySchema.index({ steamId: 1, date: 1 }, { unique: true });

export const XpDayModel = defineModel("XpDay", xpDaySchema);
export type XpDay = InferSchemaType<typeof xpDaySchema>;

/* -------------------------------------------------------------------------- */
/* XpEntry: the XP side of the player's ledger, one row per `Profile.score`    */
/* increase, shaped like LedgerEntry (reason, ref, score after). Written by    */
/* `recordXpEntry` (services/core/xp-ledger.ts) in the same transaction as the */
/* increase: the reward kernel, EXP packs, the collection book, Titan Farm     */
/* harvests and Fort Fortune maps. No history from before it shipped.         */
/* -------------------------------------------------------------------------- */
const xpEntrySchema = new Schema(
	{
		/** `Profile.score` right after this entry. */
		balanceAfter: { required: true, type: Number },
		createdAt: { default: Date.now, immutable: true, type: Date },
		delta: { required: true, type: Number },
		meta: { type: Schema.Types.Mixed },
		/** Same names as the wallet ledger ("game:roundWon", "farm.harvest"). */
		reason: { required: true, type: String },
		refId: { type: String },
		refType: { type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "xp_entries", versionKey: false }
);
// The ledger pages by (createdAt, _id); the reason variant serves its filter.
indexXpEntrySchema(xpEntrySchema);

export const XpEntryModel = defineModel("XpEntry", xpEntrySchema);
export type XpEntry = InferSchemaType<typeof xpEntrySchema>;

/* -------------------------------------------------------------------------- */
/* LedgerCheckRun: the latest check that every balance equals its ledger      */
/* (services/commerce/ledger-check.ts). One document, key "latest", replaced  */
/* by each run of the nightly job or a staff "Check now".                     */
/* -------------------------------------------------------------------------- */
const ledgerCheckFlagSchema = new Schema(
	{
		balance: { required: true, type: Number },
		currency: { required: true, type: String },
		last: { default: null, type: Number },
		ledger: { required: true, type: Number },
		userId: { required: true, type: ObjectId },
	},
	{ _id: false }
);

const ledgerCheckRunSchema = new Schema(
	{
		checked: { default: 0, type: Number },
		flagged: { default: [], type: [ledgerCheckFlagSchema] },
		flaggedCount: { default: 0, type: Number },
		key: { required: true, type: String, unique: true },
		ranAt: { required: true, type: Date },
	},
	{ collection: "ledger_check_runs", versionKey: false }
);

export const LedgerCheckRunModel = defineModel(
	"LedgerCheckRun",
	ledgerCheckRunSchema
);
export type LedgerCheckRun = InferSchemaType<typeof ledgerCheckRunSchema>;

/* -------------------------------------------------------------------------- */
/* EconomySnapshot: what every player held, by country, at `takenAt`          */
/* (services/commerce/economy.ts). One document, key "latest", replaced every */
/* six hours or by a staff "Refresh". Amounts per currency (credits in cents, */
/* xp = Profile.score): totals, holders (balance above 0) and the ten biggest */
/* holders. The ledger rows since `takenAt` bring it up to now.               */
/* -------------------------------------------------------------------------- */
const economyCountrySchema = new Schema(
	{
		/** `Profile.country` as stored ("" for none). */
		country: { default: "", type: String },
		holders: { default: () => ({}), type: Schema.Types.Mixed },
		players: { default: 0, type: Number },
		/** Per currency: [{ userId, balance }], biggest first. */
		top: { default: () => ({}), type: Schema.Types.Mixed },
		totals: { default: () => ({}), type: Schema.Types.Mixed },
	},
	{ _id: false }
);

const economySnapshotSchema = new Schema(
	{
		countries: { default: [], type: [economyCountrySchema] },
		key: { required: true, type: String, unique: true },
		/** How long the read of every profile took. */
		tookMs: { default: 0, type: Number },
		takenAt: { required: true, type: Date },
	},
	{ collection: "economy_snapshots", versionKey: false }
);

export const EconomySnapshotModel = defineModel(
	"EconomySnapshot",
	economySnapshotSchema
);
export type EconomySnapshot = InferSchemaType<typeof economySnapshotSchema>;
