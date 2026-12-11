// Game domain models: challenges-contracts — owned by the challenges-contracts game domain
// (docs/game/ARCHITECTURE.md §15.2). Wiring in ./index.ts is pre-done.
//
// - GameContractReward: legacy `job_reward` (contract → store item × quantity).
//   Legacy "Display" items 2301/2302/2303/3226 are kept as items and mapped to
//   typed kernel rewards (credits $, XP, gems, battle-pass XP) at turn-in.
// - GameContractMeta: legacy `job` columns the progression `Contract` model
//   does not carry (author, level 1–5, score goal, time limit), plus the
//   contracts hub's category (job / side / class), class rank and level gate.
// - ContractsConfig: staff tunables of contracts (side contracts per day).
// - GameContractSlot: one per user; serialises `contracts.accept` (a write
//   conflict on this document makes the one-active-contract rule race-free).
// - GameCommunityLaw: law module + normalised filter of a community challenge
//   definition (legacy `challenge_community.law_module` / `challenge_module_*`),
//   which the challenges `CommunityChallenge` model does not carry.
// - GameQuickChallengeWin: one paid quick-challenge win per (server, round key).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { Mixed, ObjectId } = Schema.Types;

/* ------------------------------ job_reward -------------------------------- */

const gameContractRewardSchema = new Schema(
	{
		...legacyField,
		contractId: { ref: "Contract", required: true, type: ObjectId }, // job_id
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		quantity: { default: 1, min: 0, type: Number }, // quantity
	},
	{ collection: "game_contract_rewards", timestamps: true }
);
gameContractRewardSchema.plugin(legacyPlugin);
gameContractRewardSchema.index({ contractId: 1 });

export const GameContractRewardModel = defineModel(
	"GameContractReward",
	gameContractRewardSchema
);
export type GameContractReward = InferSchemaType<
	typeof gameContractRewardSchema
>;

/* ----------------------------- job (extra columns) ------------------------- */

const gameContractMetaSchema = new Schema(
	{
		/** NPC "giver" shown in the ConTracker (legacy `job.author`). */
		author: { default: "", trim: true, type: String },
		/** job: the restocking board. side: no fees, daily cap. class: ranked, level-gated. */
		category: {
			default: "job",
			enum: ["job", "side", "class"],
			type: String,
		},
		contractId: { ref: "Contract", required: true, type: ObjectId },
		/** Difficulty stars 1–5 (legacy `job.level`). */
		level: { default: 1, max: 5, min: 0, type: Number },
		/** Player level needed to accept (0: none). */
		minLevel: { default: 0, min: 0, type: Number },
		/** Score contracts: CP goal; 0 = task contract (legacy `job.score`). */
		scoreGoal: { default: 0, min: 0, type: Number },
		/** Class contracts: rank (s, ss, sss, grand, year10, year100). */
		tier: {
			default: null,
			enum: ["s", "ss", "sss", "grand", "year10", "year100", null],
			type: String,
		},
		/** Seconds from acceptance to the deadline (legacy `job.timelimit`). */
		timeLimitSeconds: { default: 0, min: 0, type: Number },
	},
	{ collection: "game_contract_meta", timestamps: true }
);
gameContractMetaSchema.index({ contractId: 1 }, { unique: true });

export const GameContractMetaModel = defineModel(
	"GameContractMeta",
	gameContractMetaSchema
);
export type GameContractMeta = InferSchemaType<typeof gameContractMetaSchema>;

/* ------------------------------ staff tunables ---------------------------- */

export const CONTRACTS_CONFIG_KEY = "contracts";

const contractsConfigSchema = new Schema(
	{
		key: { default: CONTRACTS_CONFIG_KEY, type: String },
		/** Side contracts a player may start per UTC day. */
		sidePerDay: { default: 6, max: 100, min: 0, type: Number },
	},
	{ collection: "contracts_config", timestamps: true }
);
contractsConfigSchema.index({ key: 1 }, { unique: true });

export const ContractsConfigModel = defineModel(
	"ContractsConfig",
	contractsConfigSchema
);
export type ContractsConfig = InferSchemaType<typeof contractsConfigSchema>;

/* ------------------------------ accept lock ------------------------------- */

const gameContractSlotSchema = new Schema(
	{
		/** Run accepted last (may since be rewarded/abandoned/overdue). */
		runId: { default: null, ref: "ContractRun", type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "game_contract_slots", timestamps: true }
);
gameContractSlotSchema.index({ userId: 1 }, { unique: true });

export const GameContractSlotModel = defineModel(
	"GameContractSlot",
	gameContractSlotSchema
);

/* ------------------------- community challenge law ------------------------ */

const gameCommunityLawSchema = new Schema(
	{
		challengeId: {
			ref: "CommunityChallenge",
			required: true,
			type: ObjectId,
		},
		/** Normalised LawFilter (`parseLegacyLawParameters`). */
		filter: { type: Mixed },
		/** LAW module code (`kill`, `damage`, …). */
		module: { required: true, trim: true, type: String },
	},
	{ collection: "game_community_laws", timestamps: true }
);
gameCommunityLawSchema.index({ challengeId: 1 }, { unique: true });

export const GameCommunityLawModel = defineModel(
	"GameCommunityLaw",
	gameCommunityLawSchema
);

/* ------------------------- community week deltas -------------------------- */

/**
 * Community week progress not folded into `CommunityChallengeWeek.progress`
 * yet. A `counters.delta` inserts one row in its event transaction (an
 * insert never conflicts); `foldCommunityWeek` moves the rows into the week
 * document in one short transaction after commit (and the
 * `game-community-fold` job as the backstop), so the shared week document is
 * never written by event transactions (docs/game/ARCHITECTURE.md §9).
 */
const gameCommunityDeltaSchema = new Schema(
	{
		delta: { min: 0, required: true, type: Number },
		weekId: {
			ref: "CommunityChallengeWeek",
			required: true,
			type: ObjectId,
		},
	},
	{ collection: "game_community_deltas", timestamps: false }
);
gameCommunityDeltaSchema.index({ weekId: 1, _id: 1 });

export const GameCommunityDeltaModel = defineModel(
	"GameCommunityDelta",
	gameCommunityDeltaSchema
);

/* ---------------------------- quick challenges ---------------------------- */

const gameQuickChallengeWinSchema = new Schema(
	{
		cents: { required: true, type: Number },
		challengeKey: { required: true, type: String },
		eventId: { required: true, type: String },
		kind: { default: 0, type: Number },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "game_quick_challenge_wins", timestamps: true }
);
gameQuickChallengeWinSchema.index(
	{ serverId: 1, challengeKey: 1 },
	{ unique: true }
);
gameQuickChallengeWinSchema.index({ serverId: 1, createdAt: -1 });

export const GameQuickChallengeWinModel = defineModel(
	"GameQuickChallengeWin",
	gameQuickChallengeWinSchema
);

/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling, packages/migrate).     */
/* The other game columns of `job`, `job_task` and `challenge_community` land  */
/* in `legacyExtra` and are backfilled by                                      */
/* apps/server/src/services/game/challenges-contracts/import.ts.               */
/* -------------------------------------------------------------------------- */
export const gameChallengesContractsLegacyTableMap = {
	job_reward: {
		collection: "game_contract_rewards",
		fields: {
			id: "legacyId",
			item_id: "itemId",
			job_id: "contractId",
			quantity: "quantity",
		},
		model: "GameContractReward",
		refs: { item_id: "StoreItem", job_id: "Contract" },
	},
} as const;
