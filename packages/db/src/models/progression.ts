// Work package: progression
//
// Contracts/jobs, dailies, campaigns, battle pass (quests in quests.ts,
// seasons in seasons.ts). The legacy map below still covers the quest tables.
//
// Legacy tables: quest, quest_inventory, quest_report, job, job_available,
// job_run, job_task, campaign, battlepass. Dailies (user.daily*,
// activity_streak) and weekly playtime flags (user.weekly_*) live on the core
// Profile (`daily.*`, `activityStreak`, `weekly.*`).
//
// Naming: legacy `job*` tables become `Contract*` models so they never clash
// with the scheduler's core `JobRun` model / `job_runs` collection.
import { type InferSchemaType, Schema } from "mongoose";

import { exemptLegacy, legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId, Mixed } = Schema.Types;

/**
 * Contract kinds (`Contract.kind`); unset means a staff contract. `team`: a
 * team contract (a side quest a game server runs, #1251), one per quest kind,
 * never offered: its runs are written when a won quest pays its players.
 */
export const CONTRACT_KINDS = ["player", "team"] as const;
/** Query filter of every staff (not player, not team) contract. */
export const STAFF_CONTRACT_FILTER: {
	kind: { $nin: (typeof CONTRACT_KINDS)[number][] };
} = { kind: { $nin: [...CONTRACT_KINDS] } };

/* -------------------------------------------------------------------------- */
/* job → Contract (definition)                                                */
/* -------------------------------------------------------------------------- */
const contractSchema = new Schema(
	{
		...legacyField, // id
		/**
		 * Voice line played to the player who accepts this contract (#328): a
		 * sound path under `sound/` (stock TF2 or Titan content), for example
		 * "vo/announcer_success.mp3". Unset = the generic accept sound.
		 */
		acceptSound: { type: String },
		/** `campaign` contracts: the campaign pack it stands for. One each. */
		campaignSetId: { ref: "ChallengeSet", type: ObjectId },
		/** 1-100: chance (%) that each empty slot is restocked per restock run. */
		chance: { default: 100, max: 100, min: 0, type: Number }, // chance
		/** Not in the inferred legacy schema: display text for the new UI. */
		description: { default: "", type: String },
		enabled: { default: true, type: Boolean }, // enabled
		/**
		 * Holiday of the legacy calendar (@hype/game-contract `HOLIDAYS`, for
		 * example "halloween") when this is an event contract: restock only
		 * offers it while the holiday is on, so its offers run out after it
		 * (#365). Unset: restocked all year.
		 */
		event: { type: String },
		/** Seconds an offered contract stays available. */
		expireSeconds: { default: 86_400, min: 0, type: Number }, // expire
		/**
		 * When it was on the board for the first time: from then on it is a new
		 * contract to players (services/whats-new, #1559). Unset on contracts from
		 * before that and on those that take no turns.
		 */
		firstOfferedAt: { type: Date },
		/** Max number of concurrently available offers of this contract. */
		maxQuantity: { default: 1, min: 0, type: Number }, // maxquantity
		/** Game API: normalised LawFilter applied to every task of the contract (optional). */
		filter: { type: Mixed },
		/**
		 * `player`: a paid player contract (PlayerContract owns its offers, runs
		 * and money). Unset = a staff contract (legacy rows). Restock, purge and
		 * the staff contract editor never touch player contracts.
		 */
		kind: { enum: CONTRACT_KINDS, type: String },
		/**
		 * When it last got a turn on the board: the ones that waited longest go
		 * next (services/progression/contract-rotation.ts, #853).
		 */
		lastOfferedAt: { type: Date },
		/** Not in the inferred legacy schema: display name for the new UI. */
		name: { default: "", type: String },
		/**
		 * Set on contracts the server wrote: `pool` (the job pool, #853),
		 * `theme` (a challenge of an ended theme, #1411) or `guild` (only guilds
		 * can pick it; never on the board). `campaign`: the copy a campaign pack
		 * had on the Market for a while (#1627); all are off, no new ones.
		 */
		origin: { enum: ["campaign", "guild", "pool", "theme"], type: String },
		/**
		 * `campaign` contracts: off since then because the pack was out of play.
		 * Unset now that all of them are off for good.
		 */
		parkedAt: { type: Date },
		/** `theme` contracts: the challenge it was made from. One contract each. */
		sourceChallengeId: { ref: "Challenge", type: ObjectId },
	},
	{ collection: "contracts", timestamps: true }
);
contractSchema.plugin(legacyPlugin);
contractSchema.index({ enabled: 1 });
contractSchema.index(
	{ sourceChallengeId: 1 },
	{
		partialFilterExpression: { sourceChallengeId: { $type: "objectId" } },
		unique: true,
	}
);
contractSchema.index(
	{ campaignSetId: 1 },
	{
		partialFilterExpression: { campaignSetId: { $type: "objectId" } },
		unique: true,
	}
);

export const ContractModel = defineModel("Contract", contractSchema);
export type Contract = InferSchemaType<typeof contractSchema>;

/* -------------------------------------------------------------------------- */
/* job_available → ContractOffer (currently offered contracts)                */
/* -------------------------------------------------------------------------- */
const contractOfferSchema = new Schema(
	{
		...legacyField, // id
		contractId: { ref: "Contract", required: true, type: ObjectId }, // job_id
		/** Derived: stockedAt + contract.expireSeconds (kept for cheap queries). */
		expiresAt: { required: true, type: Date },
		/** Restock run that created it + slot index (idempotency of the restock job). */
		restockKey: { type: String },
		slot: { type: Number },
		stockedAt: { default: Date.now, type: Date }, // date (unix ts)
	},
	{ collection: "contract_offers", versionKey: false }
);
contractOfferSchema.plugin(legacyPlugin);
// The contract board (services/game/challenges-contracts/contract-offers.ts)
// reads live offers sorted `{ expiresAt, _id }`, all of them or one
// contract's. Both indexes end in `_id` so the sort needs no SORT stage, and
// the board read is covered (it only projects `contractId` and `expiresAt`).
// They replace `{ contractId, expiresAt }` and `{ expiresAt }`, their prefixes.
contractOfferSchema.index({ contractId: 1, expiresAt: 1, _id: 1 });
contractOfferSchema.index({ expiresAt: 1, _id: 1, contractId: 1 });
contractOfferSchema.index(
	{ contractId: 1, restockKey: 1, slot: 1 },
	{
		partialFilterExpression: { restockKey: { $gt: "" } },
		unique: true,
	}
);

export const ContractOfferModel = defineModel(
	"ContractOffer",
	contractOfferSchema
);
export type ContractOffer = InferSchemaType<typeof contractOfferSchema>;

/** Game API lifecycle of a contract run (docs/game/ARCHITECTURE.md §11.3). */
export const CONTRACT_RUN_STATUSES = [
	"active",
	"complete",
	"rewarded",
	"abandoned",
	"overdue",
	/** A side contract whose timer ran out (no cost). */
	"expired",
] as const;
export type ContractRunStatus = (typeof CONTRACT_RUN_STATUSES)[number];

/* -------------------------------------------------------------------------- */
/* job_run → ContractRun (accepted contract instance, created by the game)    */
/* -------------------------------------------------------------------------- */
const contractRunSchema = new Schema(
	{
		...legacyField, // id
		/** Game API lifecycle timestamps. */
		acceptedAt: { type: Date },
		/**
		 * Contract category at acceptance (job, side, class); legacy rows: job.
		 * `team`: a won team contract (`team` below), so it never counts as a
		 * job or side contract (rank clears, the side daily cap).
		 */
		category: { enum: ["job", "side", "class", "team"], type: String },
		completedAt: { type: Date },
		contractId: { ref: "Contract", required: true, type: ObjectId }, // job_id
		/** The entry fee paid for this run (#214); unset when it was free. */
		entryFee: {
			type: new Schema(
				{
					amount: { min: 1, required: true, type: Number },
					currency: {
						enum: ["credits", "gems"],
						required: true,
						type: String,
					},
					/** Set by the write that gives it back, so that happens once. */
					refundedAt: { type: Date },
				},
				{ _id: false }
			),
		},
		/** Last time progress from the game reached this run (the hub's pace). */
		lastProgressAt: { type: Date },
		/** What the overdue sweep really took (#5944); unset on older runs. */
		lateFeeCents: { min: 0, type: Number },
		/** Game API: the offer the run was accepted from. */
		offerId: { ref: "ContractOffer", type: ObjectId },
		/** Tracked (pinned) by the player on the contracts hub (#979). */
		pinned: { default: false, type: Boolean },
		/**
		 * Seconds played (AFK included) while the run was active, added by every
		 * playtime flush of the game. Unset on runs from before tracking.
		 */
		playedSeconds: { min: 0, type: Number },
		rewardedAt: { type: Date },
		/** Game API: score of score-based contracts. */
		score: { default: 0, type: Number },
		/** Game API lifecycle (CONTRACT_RUN_STATUSES). Legacy rows have no status. */
		status: { enum: CONTRACT_RUN_STATUSES, type: String },
		/** Not in the inferred legacy schema (game plugin columns); optional. */
		steamId: { type: String },
		/**
		 * A team contract this player helped win (#1251): written `rewarded` by
		 * the event that paid them, `teamcontracts.complete` (old plugins:
		 * `sidequests.complete` or `missions.complete`, whose `runId` is a
		 * `GameMissionRun`). `runId` is the run (one entry per player and run),
		 * `xp` the XP actually paid.
		 */
		team: {
			type: new Schema(
				{
					kind: { required: true, type: String },
					runId: { ref: "GameSideQuestRun", required: true, type: ObjectId },
					xp: { min: 0, required: true, type: Number },
				},
				{ _id: false }
			),
		},
		userId: { ref: "User", type: ObjectId },
		/** Guild points of the run before its first progress in that week (#4069). */
		weekMark: {
			type: new Schema(
				{
					points: { min: 0, required: true, type: Number },
					weekStart: { required: true, type: Date },
				},
				{ _id: false }
			),
		},
	},
	{ collection: "contract_runs", timestamps: true }
);
contractRunSchema.plugin(legacyPlugin);
contractRunSchema.index({ contractId: 1 });
contractRunSchema.index({ userId: 1, createdAt: -1 });
contractRunSchema.index({ userId: 1, status: 1 });
// Side contracts started today (the daily cap) and the overdue / expiry sweep.
contractRunSchema.index({ userId: 1, category: 1, acceptedAt: -1 });
contractRunSchema.index({ status: 1, acceptedAt: 1, _id: 1 });
contractRunSchema.index({ category: 1, status: 1, acceptedAt: 1, _id: 1 });

export const ContractRunModel = defineModel("ContractRun", contractRunSchema);
export type ContractRun = InferSchemaType<typeof contractRunSchema>;

/* -------------------------------------------------------------------------- */
/* job_task → ContractTask                                                    */
/* Template rows have `contractId` and no `runId`; per-run rows have `runId`.  */
/* -------------------------------------------------------------------------- */
const contractTaskSchema = new Schema(
	{
		...legacyField, // (no PK in the inferred schema)
		contractId: { ref: "Contract", type: ObjectId }, // job_id
		/** Not in the inferred legacy schema: other game-plugin columns, kept verbatim. */
		data: { type: Mixed },
		description: { default: "", type: String },
		/** Game API: normalised LawFilter of the task. */
		filter: { type: Mixed },
		goal: { default: 0, type: Number },
		/** Game API: LAW module the task tracks. */
		lawModuleId: { ref: "LawModule", type: ObjectId },
		progress: { default: 0, type: Number },
		runId: { ref: "ContractRun", type: ObjectId }, // job_uid
	},
	{ collection: "contract_tasks", timestamps: true }
);
contractTaskSchema.plugin(legacyPlugin);
contractTaskSchema.index({ contractId: 1, runId: 1 });
contractTaskSchema.index({ runId: 1 });

export const ContractTaskModel = defineModel(
	"ContractTask",
	contractTaskSchema
);
export type ContractTask = InferSchemaType<typeof contractTaskSchema>;

/* -------------------------------------------------------------------------- */
/* campaign → Campaign (battle pass seasons)                                  */
/* -------------------------------------------------------------------------- */
const campaignSchema = new Schema(
	{
		...legacyField, // id
		banner: { default: "", type: String }, // banner (URL)
		enabled: { default: true, type: Boolean }, // enabled (!= 0 shown)
		endsAt: { required: true, type: Date }, // end (unix ts)
		name: { required: true, trim: true, type: String }, // name
		/** The season this pass belongs to (#532): its dates follow that season. Unset: a pass staff made. */
		seasonNumber: { min: 1, type: Number },
		/** URL slug; legacy also used it as suffix of user.battlepass_<url>/swords_<url>. */
		slug: {
			lowercase: true,
			required: true,
			trim: true,
			type: String,
			unique: true,
		}, // url
		startsAt: { required: true, type: Date }, // start (unix ts)
	},
	{ collection: "campaigns", timestamps: true }
);
campaignSchema.plugin(legacyPlugin);
// Legacy campaign 3 has no start or end.
exemptLegacy(campaignSchema, { endsAt: ["required"], startsAt: ["required"] });
campaignSchema.index({ enabled: 1, startsAt: -1 });
// One pass per season.
campaignSchema.index({ seasonNumber: 1 }, { sparse: true, unique: true });

export const CampaignModel = defineModel("Campaign", campaignSchema);
export type Campaign = InferSchemaType<typeof campaignSchema>;

/* -------------------------------------------------------------------------- */
/* battlepass → BattlepassReward (level → item track of a campaign)           */
/* -------------------------------------------------------------------------- */
const battlepassRewardSchema = new Schema(
	{
		...legacyField, // (no PK in legacy)
		campaignId: { ref: "Campaign", required: true, type: ObjectId }, // campaign_id
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		level: { min: 0, required: true, type: Number }, // level
		/** Was on the pass before: who got the item then does not get it again (#5054). */
		returned: { type: Boolean },
	},
	{ collection: "battlepass_rewards", timestamps: true }
);
battlepassRewardSchema.plugin(legacyPlugin);
battlepassRewardSchema.index({ campaignId: 1, level: 1 });

export const BattlepassRewardModel = defineModel(
	"BattlepassReward",
	battlepassRewardSchema
);
export type BattlepassReward = InferSchemaType<typeof battlepassRewardSchema>;

/* -------------------------------------------------------------------------- */
/* user.battlepass_<url> / user.swords_<url> → BattlepassProgress (new)       */
/* Legacy stored progress in dynamic per-campaign columns of `user`; this     */
/* normalises it to one document per (user, campaign).                        */
/* -------------------------------------------------------------------------- */
export const MAX_SWORDS = 10;

const battlepassProgressSchema = new Schema(
	{
		campaignId: { ref: "Campaign", required: true, type: ObjectId },
		level: { default: 0, min: 0, type: Number }, // user.battlepass_<url>
		steamId: { type: String },
		swords: { default: 0, max: MAX_SWORDS, min: 0, type: Number }, // user.swords_<url> (0-10)
		userId: { ref: "User", required: true, type: ObjectId },
		/** Game API: XP inside the current battle-pass level (reward kernel `battlepassXp`). */
		xp: { default: 0, min: 0, type: Number },
	},
	{ collection: "battlepass_progress", timestamps: true }
);
battlepassProgressSchema.index({ campaignId: 1, userId: 1 }, { unique: true });
// The highest level any player reached on a pass (#5054).
battlepassProgressSchema.index({ campaignId: 1, level: -1 });

export const BattlepassProgressModel = defineModel(
	"BattlepassProgress",
	battlepassProgressSchema
);
export type BattlepassProgress = InferSchemaType<
	typeof battlepassProgressSchema
>;

/* -------------------------------------------------------------------------- */
/* Migration map (consumed by the migration tooling).                          */
/* Dynamic `user.battlepass_<url>` / `user.swords_<url>` columns are owned by  */
/* the core `user` mapping; the migration should copy them into               */
/* BattlepassProgress (campaign looked up by slug = <url>).                    */
/* -------------------------------------------------------------------------- */
export const progressionLegacyTableMap = {
	battlepass: {
		collection: "battlepass_rewards",
		fields: {
			campaign_id: "campaignId",
			item_id: "itemId",
			level: "level",
		},
		model: "BattlepassReward",
		refs: { campaign_id: "Campaign", item_id: "StoreItem" },
	},
	campaign: {
		collection: "campaigns",
		fields: {
			banner: "banner",
			enabled: "enabled", // tinyint != 0 → true
			end: "endsAt", // unix ts → Date
			id: "legacyId",
			name: "name",
			start: "startsAt", // unix ts → Date
			url: "slug",
		},
		model: "Campaign",
		refs: {},
	},
	job: {
		collection: "contracts",
		fields: {
			chance: "chance",
			enabled: "enabled", // tinyint → boolean
			expire: "expireSeconds",
			id: "legacyId",
			maxquantity: "maxQuantity",
		},
		model: "Contract",
		refs: {},
	},
	job_available: {
		collection: "contract_offers",
		fields: {
			date: "stockedAt", // unix ts → Date; also set expiresAt = stockedAt + job.expire
			id: "legacyId",
			job_id: "contractId",
		},
		model: "ContractOffer",
		refs: { job_id: "Contract" },
	},
	job_run: {
		collection: "contract_runs",
		// Game plugin columns (titan/contract/accept.sp, complete.sp): the dates
		// are unix seconds (converted by the import rule), `status` stays in
		// legacyExtra (0 open, 1 complete, 2 rewarded, 3 abandoned, 4 overdue)
		// and only the game backfill opens the runs still open at cutover.
		fields: {
			accepted: "acceptedAt",
			completed: "completedAt",
			id: "legacyId",
			job_id: "contractId",
			score: "score",
			steamid: "steamId", // Steam3 → SteamID64; no userId (set when opened)
		},
		model: "ContractRun",
		refs: { job_id: "Contract" },
	},
	job_task: {
		collection: "contract_tasks",
		fields: {
			job_id: "contractId",
			job_uid: "runId",
		},
		model: "ContractTask",
		refs: { job_id: "Contract", job_uid: "ContractRun" },
	},
	quest: {
		collection: "quests",
		fields: {
			quest_description: "description",
			quest_enabled: "enabled", // tinyint → boolean
			quest_id: "legacyId",
			quest_points: "points",
			quest_reward: "reward",
		},
		model: "Quest",
		refs: {},
	},
	quest_inventory: {
		collection: "quest_inventory",
		fields: {
			quest_id: "questId",
			quest_progress: "progress",
			quest_status: "status",
			steamid: "steamId", // Steam3 → SteamID64; also resolve userId via Profile.steamId
		},
		model: "PlayerQuest",
		refs: { quest_id: "Quest", steamid: "User" },
	},
	quest_report: {
		collection: "quest_reports",
		fields: {
			description: "description",
			id: "legacyId",
			quest_id: "questId",
			steamid: "steamId", // Steam3 → SteamID64; also resolve userId via Profile.steamId
			time: "createdAt", // unix ts → Date
		},
		model: "QuestReport",
		refs: { quest_id: "Quest", steamid: "User" },
	},
} as const;
