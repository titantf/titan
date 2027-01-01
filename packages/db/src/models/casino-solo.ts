// Mines, Plinko and Slide (#6313): a round of one player against the table. The
// rules are in @hype/contracts (mines-rules.ts, plinko-rules.ts and
// slide-rules.ts).
//
// A player always has one round ready in each game. It is made before the bet,
// with its result fixed and its hash shown, and holds no coins. The bet turns it
// into an open round (Mines) or a settled one (Plinko, Slide) and makes the next.
// `serverSeed` and `result` are secret until then: a query has to ask for them.
import { PLINKO_RISKS } from "@hype/contracts/plinko-rules";
import { SOLO_GAMES, SOLO_TABLES } from "@hype/contracts/solo-rules";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;
const YEAR_SECONDS = 365 * 86_400;

export const CASINO_SOLO_STATUSES = [
	"ready",
	"open",
	"settled",
	"refunded",
] as const;
export type CasinoSoloStatus = (typeof CASINO_SOLO_STATUSES)[number];

const casinoSoloRoundSchema = new Schema(
	{
		/** When the bet was placed; `createdAt` is when the round was made ready. */
		betAt: { type: Date },
		/** Lucky Coins of the bet; not set while the round is ready. */
		coins: { min: 1, type: Number },
		createdAt: { required: true, type: Date },
		game: { enum: SOLO_GAMES, required: true, type: String },
		/** Mines: the gems found so far, in the order they were found. */
		gems: { default: undefined, type: [Number] },
		/** sha256(`${serverSeed}-${publicSeed}-${number}-${result}`). */
		hash: { required: true, type: String },
		/** Mines: the mine that ended the round. */
		hit: { min: 0, type: Number },
		/** Mines: how many there are. */
		mines: { min: 1, type: Number },
		/** What the round paid, in hundredths of the bet; once it is over. */
		multiplier: { min: 0, type: Number },
		/** Counts the rounds of a game over all its players. */
		number: { min: 1, required: true, type: Number },
		/** The result, once the round is over (`result` is secret till then). */
		outcome: { type: String },
		/** Lucky Coins paid to the player, the bet included. */
		payout: { default: 0, min: 0, required: true, type: Number },
		publicSeed: { required: true, type: String },
		/** Worked out of the seeds before the bet. Secret until the end. */
		result: { required: true, select: false, type: String },
		/** Plinko: how far the pays of the slots lie apart. */
		risk: { enum: PLINKO_RISKS, type: String },
		serverSeed: { required: true, select: false, type: String },
		settledAt: { type: Date },
		status: {
			default: "ready",
			enum: CASINO_SOLO_STATUSES,
			required: true,
			type: String,
		},
		table: { enum: SOLO_TABLES, type: String },
		/** Slide: the multiplier the reel has to reach, in hundredths. */
		target: { min: 0, type: Number },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "casino_solo_rounds", versionKey: false }
);
// The two rules everything else stands on: one round ready and one round open
// for a player in a game, whatever comes at the same time.
casinoSoloRoundSchema.index(
	{ userId: 1, game: 1 },
	{
		name: "one_ready_round",
		partialFilterExpression: { status: "ready" },
		unique: true,
	}
);
casinoSoloRoundSchema.index(
	{ userId: 1, game: 1, status: 1 },
	{
		name: "one_open_round",
		partialFilterExpression: { status: "open" },
		unique: true,
	}
);
casinoSoloRoundSchema.index({ game: 1, number: 1 }, { unique: true });
// A player's own rounds, newest first.
casinoSoloRoundSchema.index({ userId: 1, game: 1, number: -1, _id: -1 });
// The rounds of everybody, newest first.
casinoSoloRoundSchema.index(
	{ game: 1, number: -1, _id: -1 },
	{ partialFilterExpression: { status: "settled" } }
);
// The open rounds the weekly Lucky Coins reset gives back.
casinoSoloRoundSchema.index(
	{ status: 1 },
	{ partialFilterExpression: { status: "open" } }
);
// A round goes by itself a year after its end. One that is ready or open has no
// `settledAt` and stays. The coins stay in the ledger.
casinoSoloRoundSchema.index(
	{ settledAt: 1 },
	{ expireAfterSeconds: YEAR_SECONDS }
);
export type CasinoSoloRound = InferSchemaType<typeof casinoSoloRoundSchema>;
export const CasinoSoloRoundModel = defineModel(
	"CasinoSoloRound",
	casinoSoloRoundSchema
);
