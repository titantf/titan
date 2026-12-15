// Game domain models: casino — owned by the casino game domain
// (docs/game/ARCHITECTURE.md §15.2). Wiring in ./index.ts is pre-done.
//
// Every escrow is a document whose `status` moves exactly once out of its open
// state inside a transaction (conditional update), so a refund or payout can
// never run twice: `GameJackpotRound` (open → drawn | refunded),
// `GameDuel` (open → settled | cancelled), `GameTowerRun` (active → lost |
// cashedOut | refunded), `GameBounty` (open → claimed). `GameTargetRound`
// records each paid target elimination (unique per server and roundKey).
//
// Money is integer cents. Players are `userId` (User) + `steamId` (SteamID64).
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Provably-fair commitment: sha256(serverSeed) is published before the outcome. */
const fairFields = {
	/** Public seed of the draw (round id / duel id / run id). */
	clientSeed: { required: true, type: String },
	/** Secret until the outcome is known. */
	serverSeed: { required: true, select: false, type: String },
	serverSeedHash: { required: true, type: String },
} as const;

/* -------------------------------------------------------------------------- */
/* GameJackpotRound — in-game jackpot (legacy casino/jackpot.sp, in memory).   */
/* -------------------------------------------------------------------------- */
export const GAME_JACKPOT_STATUSES = ["open", "drawn", "refunded"] as const;

const jackpotEntrySchema = new Schema(
	{
		cents: { min: 0, required: true, type: Number },
		/** `<installId>:<seq>` of the deposit. */
		eventId: { required: true, type: String },
		name: { default: "", type: String },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ _id: false }
);

const gameJackpotRoundSchema = new Schema(
	{
		...fairFields,
		drawEventId: { type: String },
		drawnAt: { type: Date },
		entries: { default: [], type: [jackpotEntrySchema] },
		installId: { required: true, type: String },
		/** occurredAt of the newest event of the round (deposit/draw/refund). */
		lastEventAt: { required: true, type: Date },
		map: { default: "", type: String },
		refundedAt: { type: Date },
		/** Why the round was refunded (mapEnd | expired). */
		refundReason: { type: String },
		/** Plugin-chosen round key (unique per server). */
		roundId: { required: true, type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		/** occurredAt of the first deposit. */
		startedAt: { required: true, type: Date },
		status: { default: "open", enum: GAME_JACKPOT_STATUSES, type: String },
		totalCents: { default: 0, min: 0, type: Number },
		winnerSteamId: { type: String },
		winnerUserId: { ref: "User", type: ObjectId },
	},
	{ collection: "game_jackpot_rounds", timestamps: true }
);
gameJackpotRoundSchema.index({ serverId: 1, roundId: 1 }, { unique: true });
gameJackpotRoundSchema.index({ serverId: 1, status: 1, startedAt: 1 });
gameJackpotRoundSchema.index({ status: 1, lastEventAt: 1 });

export const GameJackpotRoundModel = defineModel(
	"GameJackpotRound",
	gameJackpotRoundSchema
);
export type GameJackpotRound = InferSchemaType<typeof gameJackpotRoundSchema>;

/* -------------------------------------------------------------------------- */
/* GameDuel — coinflip / betrayal RPS duels (legacy casino/{coinflip,rps}.sp). */
/* -------------------------------------------------------------------------- */
export const GAME_DUEL_GAMES = ["coinflip", "rps"] as const;
export const GAME_DUEL_STATUSES = ["open", "settled", "cancelled"] as const;

const gameDuelSchema = new Schema(
	{
		...fairFields,
		acceptEventId: { type: String },
		cancelReason: { type: String },
		challengerChoice: { required: true, select: false, type: String },
		challengerSteamId: { required: true, type: String },
		challengerUserId: { ref: "User", required: true, type: ObjectId },
		/** Rps bluff shown to the opponent. */
		claimedChoice: { type: String },
		createEventId: { required: true, type: String },
		/** occurredAt of the challenge. */
		createdAtGame: { required: true, type: Date },
		endedAt: { type: Date },
		expiresAt: { required: true, type: Date },
		flip: { type: String },
		game: { enum: GAME_DUEL_GAMES, required: true, type: String },
		installId: { required: true, type: String },
		lastEventAt: { required: true, type: Date },
		opponentChoice: { type: String },
		opponentSteamId: { required: true, type: String },
		opponentUserId: { ref: "User", required: true, type: ObjectId },
		outcome: { enum: ["challenger", "opponent", "draw"], type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		stakeCents: { min: 0, required: true, type: Number },
		status: { default: "open", enum: GAME_DUEL_STATUSES, type: String },
		winnerSteamId: { type: String },
	},
	{ collection: "game_duels", timestamps: true }
);
// One open challenge per challenger (legacy "already in an ongoing battle").
gameDuelSchema.index(
	{ challengerUserId: 1 },
	{
		name: "one_open_duel_per_challenger",
		partialFilterExpression: { status: "open" },
		unique: true,
	}
);
gameDuelSchema.index({ opponentUserId: 1, status: 1 });
gameDuelSchema.index({ serverId: 1, status: 1, createdAtGame: 1 });
gameDuelSchema.index({ status: 1, lastEventAt: 1 });

export const GameDuelModel = defineModel("GameDuel", gameDuelSchema);
export type GameDuel = InferSchemaType<typeof gameDuelSchema>;

/* -------------------------------------------------------------------------- */
/* GameTowerRun — towers ladder (legacy casino/tower.sp, in memory).           */
/* -------------------------------------------------------------------------- */
export const GAME_TOWER_DIFFICULTIES = ["easy", "medium", "hard"] as const;
export const GAME_TOWER_STATUSES = [
	"active",
	"lost",
	"cashedOut",
	"refunded",
] as const;

const gameTowerRunSchema = new Schema(
	{
		...fairFields,
		/** Rows cleared so far. */
		cleared: { default: 0, min: 0, type: Number },
		difficulty: {
			enum: GAME_TOWER_DIFFICULTIES,
			required: true,
			type: String,
		},
		endedAt: { type: Date },
		installId: { required: true, type: String },
		lastEventAt: { required: true, type: Date },
		luckyCoins: { default: 0, min: 0, type: Number },
		payoutCents: { default: 0, min: 0, type: Number },
		/** Picked columns, in row order. */
		picks: { default: [], type: [Number] },
		refundReason: { type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		/** Connection-scoped session of the runner (refund on its `session.end`). */
		sessionId: { required: true, type: String },
		stakeCents: { min: 0, required: true, type: Number },
		startEventId: { required: true, type: String },
		/** occurredAt of the start. */
		startedAt: { required: true, type: Date },
		status: { default: "active", enum: GAME_TOWER_STATUSES, type: String },
		steamId: { required: true, type: String },
		totalRows: { min: 1, required: true, type: Number },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "game_tower_runs", timestamps: true }
);
gameTowerRunSchema.index(
	{ userId: 1 },
	{
		name: "one_active_tower_run",
		partialFilterExpression: { status: "active" },
		unique: true,
	}
);
gameTowerRunSchema.index({ serverId: 1, status: 1, startedAt: 1 });
gameTowerRunSchema.index({ status: 1, lastEventAt: 1 });
gameTowerRunSchema.index({ sessionId: 1, status: 1 });

export const GameTowerRunModel = defineModel(
	"GameTowerRun",
	gameTowerRunSchema
);
export type GameTowerRun = InferSchemaType<typeof gameTowerRunSchema>;

/* -------------------------------------------------------------------------- */
/* GameBounty — legacy `bounty` (titan DB; steamid, target_steamid, reward,    */
/* date, claimed, claimed_date).                                               */
/* -------------------------------------------------------------------------- */
export const GAME_BOUNTY_STATUSES = ["open", "claimed"] as const;

const gameBountySchema = new Schema(
	{
		...legacyField, // id
		amountCents: { min: 0, required: true, type: Number }, // reward ($ → cents)
		claimedAt: { type: Date }, // claimed_date
		claimedBySteamId: { type: String }, // claimed (Steam3 → 64)
		claimedByUserId: { ref: "User", type: ObjectId },
		claimEventId: { type: String },
		placedAt: { required: true, type: Date }, // date
		placeEventId: { type: String },
		placerSteamId: { required: true, type: String }, // steamid
		placerUserId: { ref: "User", type: ObjectId },
		serverId: { ref: "GameServer", type: ObjectId },
		status: { default: "open", enum: GAME_BOUNTY_STATUSES, type: String }, // claimed = '0'
		targetSteamId: { required: true, type: String }, // target_steamid
		targetUserId: { ref: "User", type: ObjectId },
	},
	{ collection: "game_bounties", timestamps: true }
);
gameBountySchema.plugin(legacyPlugin);
gameBountySchema.index({ targetSteamId: 1, status: 1 });
gameBountySchema.index({ status: 1, targetSteamId: 1, amountCents: -1 });
gameBountySchema.index({ placerUserId: 1, placedAt: -1 });
gameBountySchema.index({ claimEventId: 1 }, { sparse: true });

export const GameBountyModel = defineModel("GameBounty", gameBountySchema);
export type GameBounty = InferSchemaType<typeof gameBountySchema>;

/* -------------------------------------------------------------------------- */
/* GameTargetRound — paid target eliminations (legacy titan/target/*).         */
/* -------------------------------------------------------------------------- */
const gameTargetRoundSchema = new Schema(
	{
		eventId: { required: true, type: String },
		killerSteamId: { required: true, type: String },
		/** occurredAt of the win. */
		paidAt: { required: true, type: Date },
		payouts: {
			default: [],
			type: [
				new Schema(
					{
						cents: { required: true, type: Number },
						steamId: { required: true, type: String },
					},
					{ _id: false }
				),
			],
		},
		roundKey: { required: true, type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		totalCents: { default: 0, type: Number },
		victimSteamId: { required: true, type: String },
	},
	{ collection: "game_target_rounds", timestamps: true }
);
gameTargetRoundSchema.index({ serverId: 1, roundKey: 1 }, { unique: true });
gameTargetRoundSchema.index({ serverId: 1, paidAt: -1 });

export const GameTargetRoundModel = defineModel(
	"GameTargetRound",
	gameTargetRoundSchema
);
export type GameTargetRound = InferSchemaType<typeof gameTargetRoundSchema>;

/**
 * Whether a legacy `bounty.claimed` value means the bounty was collected:
 * legacy wrote '0' while open and the killer's Steam3 id once claimed.
 */
export const legacyBountyClaimed = (claimed: unknown): boolean => {
	const text = String(claimed ?? "").trim();
	return text !== "" && text !== "0";
};

/** Status of an imported legacy bounty, from the raw `claimed` column. */
function legacyBountyTransform(
	doc: Record<string, unknown>,
	ctx: { raw: Record<string, unknown> }
): Record<string, unknown> {
	if (legacyBountyClaimed(ctx.raw.claimed)) {
		return { ...doc, status: "claimed" };
	}
	const { claimedAt: _at, claimedBySteamId: _by, ...open } = doc;
	return { ...open, status: "open" };
}

/** Legacy MySQL `titan` tables imported into this file's models. */
export const gameCasinoLegacyTableMap = {
	bounty: {
		collection: "game_bounties",
		// Without these the first import (9 Dec 2026) kept seconds as
		// milliseconds, Steam3 ids and every bounty open; fixed in place by
		// packages/migrate `repair:bounties`.
		convert: {
			claimed: "steamid",
			claimed_date: "unixtime",
			date: "unixtime",
			reward: "money",
			steamid: "steamid",
			target_steamid: "steamid",
		},
		fields: {
			claimed: "claimedBySteamId", // '0' → status open; Steam3 → claimedBySteamId + claimedByUserId, status claimed
			claimed_date: "claimedAt", // unix seconds
			date: "placedAt", // unix seconds
			id: "legacyId",
			reward: "amountCents", // dollars → cents
			steamid: "placerSteamId", // Steam3 → SteamID64 (+ placerUserId)
			target_steamid: "targetSteamId", // Steam3 → SteamID64 (+ targetUserId)
		},
		model: "GameBounty",
		refs: { claimed: "User", steamid: "User", target_steamid: "User" },
		transform: legacyBountyTransform,
	},
} as const;
