// Work package: coinflip
//
// Coinflips (1v1, provably fair) and the Super Jackpot (value-weighted pot,
// provably fair). Wagers are BankItems (held copies, see ./items.ts); prices are
// integer cents, snapshotted at deposit time.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Coin sides (legacy `author_selection` / `win`): 1 = red ("heads"), 2 = blue ("tails"). */
export const COINFLIP_SIDES = [1, 2] as const;
export type CoinflipSide = (typeof COINFLIP_SIDES)[number];

/** Snapshot of a staked item (display data + price when it was staked). */
const depositedItemFields = {
	bankItemId: { ref: "BankItem", required: true, type: ObjectId }, // id_of_item -> bank.id
	createdAt: { default: Date.now, type: Date }, // date
	description: { default: "", type: String }, // store_items.item_desc (snapshot)
	image: { default: "", type: String }, // store_items.item_image (snapshot)
	name: { default: "", type: String }, // store_items.item_name (snapshot)
	price: { default: 0, min: 0, type: Number }, // store_items.item_price (cents, snapshot)
	quality: { default: "", type: String }, // store_items.item_quality (snapshot)
	steamId: { default: "", type: String }, // steamid (SteamID64)
	storeItemId: { ref: "StoreItem", type: ObjectId }, // bank.item_id
	userId: { ref: "User", required: true, type: ObjectId }, // steamid -> user
} as const;

/** Where the 10% house-cut item went (legacy: one lottery_item row). */
const houseCutSchema = new Schema(
	{
		bankItemId: { type: ObjectId },
		lotteryId: { type: ObjectId },
		price: { default: 0, type: Number },
	},
	{ _id: false }
);

/* -------------------------------------------------------------------------- */
/* Coinflip — legacy `coinflip`.                                               */
/* -------------------------------------------------------------------------- */
const coinflipSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		ended: { default: false, type: Boolean }, // ended (0/1)
		endedAt: { type: Date }, // end
		/** sha256(`${serverSeed}-${win}-${publicSeed}`), published at creation. */
		hash: { required: true, type: String }, // hash
		hostId: { ref: "User", required: true, type: ObjectId }, // steamid
		hostSide: { enum: COINFLIP_SIDES, required: true, type: Number }, // author_selection
		hostSteamId: { default: "", type: String }, // steamid (SteamID64, denormalized)
		hostSum: { default: 0, min: 0, type: Number }, // author_sum (cents)
		houseCut: { type: houseCutSchema }, // (new) record of the lottery cut
		/** Public sequential number "Coinflip #N" (= legacy id for imported rows). */
		number: { required: true, type: Number },
		participantId: { default: null, ref: "User", type: ObjectId }, // participant ('' = open)
		participantSide: { enum: COINFLIP_SIDES, required: true, type: Number }, // participant_selection
		participantSteamId: { type: String }, // participant (SteamID64)
		participantSum: { default: 0, min: 0, type: Number }, // participant_sum (cents)
		publicSeed: { required: true, type: String }, // public_seed
		/** Secret until the flip ends. */
		serverSeed: { required: true, select: false, type: String }, // server_seed
		/** Pre-rolled winning side, secret until the flip ends. */
		win: { enum: COINFLIP_SIDES, required: true, select: false, type: Number }, // win
		winnerId: { ref: "User", type: ObjectId }, // winner
		winnerSteamId: { type: String }, // winner (SteamID64)
	},
	{ collection: "coinflips", timestamps: { createdAt: false, updatedAt: true } }
);
coinflipSchema.plugin(legacyPlugin);
coinflipSchema.index({ number: 1 }, { unique: true });
coinflipSchema.index({ hash: 1 });
// History cursor: {ended, number desc, _id desc} (sort ends in _id).
coinflipSchema.index({ ended: 1, number: -1, _id: -1 });
coinflipSchema.index({ hostId: 1, createdAt: -1 });
coinflipSchema.index({ participantId: 1, createdAt: -1 });
// Profile casino stats + casino leaderboard count wins per user.
coinflipSchema.index({ winnerId: 1, ended: 1 });

export const CoinflipModel = defineModel("Coinflip", coinflipSchema);
export type Coinflip = InferSchemaType<typeof coinflipSchema>;

/* -------------------------------------------------------------------------- */
/* CoinflipItem — legacy `coinflip_item`.                                      */
/* -------------------------------------------------------------------------- */
const coinflipItemSchema = new Schema(
	{
		...legacyField, // id
		...depositedItemFields,
		coinflipId: { ref: "Coinflip", required: true, type: ObjectId }, // coinflip -> coinflip.id
	},
	{ collection: "coinflip_items", versionKey: false }
);
coinflipItemSchema.plugin(legacyPlugin);
coinflipItemSchema.index({ coinflipId: 1, price: -1 });
coinflipItemSchema.index({ bankItemId: 1 });

export const CoinflipItemModel = defineModel(
	"CoinflipItem",
	coinflipItemSchema
);
export type CoinflipItem = InferSchemaType<typeof coinflipItemSchema>;

/* -------------------------------------------------------------------------- */
/* Jackpot — legacy `jackpot` (Super Jackpot rounds).                          */
/* -------------------------------------------------------------------------- */
const jackpotParticipantSchema = new Schema(
	{
		deposit: { default: 0, type: Number }, // SUM(item_price) of the user's items (cents)
		firstDepositAt: { default: Date.now, type: Date }, // MIN(jackpot_item.date) — ticket order
		itemCount: { default: 0, type: Number },
		steamId: { default: "", type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ _id: false }
);

const jackpotSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		/** When the round is drawn: next half hour + 60s after the 2nd player joined. */
		drawAt: { type: Date }, // (new; legacy cron + client countdown)
		ended: { default: false, type: Boolean }, // ended
		endedAt: { type: Date }, // end
		/** sha256(`${serverSeed}-${publicSeed}-${round}-${winningFactor}`). */
		hash: { required: true, type: String }, // hash
		houseCut: { type: houseCutSchema },
		itemCount: { default: 0, type: Number }, // COUNT(jackpot_item)
		lastDepositAt: { type: Date }, // lastdeposit
		/** Ordered by first deposit (ticket order). Embedded for an atomic "one deposit per round" guard. */
		participants: { default: [], type: [jackpotParticipantSchema] },
		publicSeed: { required: true, type: String }, // public_seed
		/** Public round number "Super Jackpot #N" (= legacy id for imported rows). */
		round: { required: true, type: Number },
		serverSeed: { required: true, select: false, type: String }, // server_seed
		sum: { default: 0, min: 0, type: Number }, // sum (cents)
		winnerChance: { type: Number }, // (new) winner deposit / sum * 100
		winnerId: { ref: "User", type: ObjectId }, // winner
		winnerSteamId: { type: String }, // winner (SteamID64)
		/** Exact decimal string that was hashed. Secret until the round ends. */
		winningFactor: { required: true, select: false, type: String }, // winning_factor
		winningTicket: { type: Number }, // (new) trunc(sum * winning_factor), cents
	},
	{ collection: "jackpots", timestamps: { createdAt: false, updatedAt: true } }
);
jackpotSchema.plugin(legacyPlugin);
jackpotSchema.index({ round: 1 }, { unique: true });
jackpotSchema.index({ hash: 1 });
// History cursor: {ended, round desc, _id desc} (sort ends in _id).
jackpotSchema.index({ ended: 1, round: -1, _id: -1 });
// Profile casino stats + casino leaderboard count wins per user.
jackpotSchema.index({ winnerId: 1, ended: 1 });
// At most one running round.
jackpotSchema.index(
	{ ended: 1 },
	{
		name: "one_active_round",
		partialFilterExpression: { ended: false },
		unique: true,
	}
);

export const JackpotModel = defineModel("Jackpot", jackpotSchema);
export type Jackpot = InferSchemaType<typeof jackpotSchema>;

/* -------------------------------------------------------------------------- */
/* JackpotItem — legacy `jackpot_item`.                                        */
/* -------------------------------------------------------------------------- */
const jackpotItemSchema = new Schema(
	{
		...legacyField, // id
		...depositedItemFields,
		jackpotId: { ref: "Jackpot", required: true, type: ObjectId }, // jackpot -> jackpot.id
	},
	{ collection: "jackpot_items", versionKey: false }
);
jackpotItemSchema.plugin(legacyPlugin);
jackpotItemSchema.index({ jackpotId: 1, _id: 1 });
jackpotItemSchema.index({ jackpotId: 1, price: -1 });
jackpotItemSchema.index({ bankItemId: 1 });

export const JackpotItemModel = defineModel("JackpotItem", jackpotItemSchema);
export type JackpotItem = InferSchemaType<typeof jackpotItemSchema>;

/* -------------------------------------------------------------------------- */
/* CoinflipCounter — sequential public numbers for coinflips / jackpot rounds. */
/* -------------------------------------------------------------------------- */
const coinflipCounterSchema = new Schema(
	{
		_id: { type: String }, // "coinflip" | "jackpot"
		seq: { default: 0, type: Number },
	},
	{ collection: "coinflip_counters", versionKey: false }
);

export const CoinflipCounterModel = defineModel(
	"CoinflipCounter",
	coinflipCounterSchema
);

/* -------------------------------------------------------------------------- */
/* Legacy table map (migration tooling).                                       */
/* Steam3 steamid columns resolve to the referenced User (ObjectId field) and */
/* the SteamID64 is also denormalized into the matching `*SteamId` field.     */
/* Unix timestamps → Date; DECIMAL dollars → integer cents.                    */
/* -------------------------------------------------------------------------- */
export const coinflipLegacyTableMap = {
	coinflip: {
		collection: "coinflips",
		fields: {
			author_selection: "hostSide",
			author_sum: "hostSum", // dollars → cents
			date: "createdAt",
			end: "endedAt",
			ended: "ended", // tinyint → boolean
			hash: "hash",
			id: "legacyId", // also copied to `number`
			participant: "participantId", // '' → null; + participantSteamId
			participant_selection: "participantSide",
			participant_sum: "participantSum", // dollars → cents
			public_seed: "publicSeed",
			server_seed: "serverSeed",
			steamid: "hostId", // + hostSteamId
			win: "win",
			winner: "winnerId", // + winnerSteamId
		},
		model: "Coinflip",
		refs: { participant: "User", steamid: "User", winner: "User" },
	},
	coinflip_item: {
		collection: "coinflip_items",
		fields: {
			coinflip: "coinflipId",
			date: "createdAt",
			id: "legacyId",
			id_of_item: "bankItemId", // + snapshot name/quality/image/description/price/storeItemId via bank.item_id → store_items
			steamid: "userId", // + steamId
		},
		model: "CoinflipItem",
		refs: { coinflip: "Coinflip", id_of_item: "BankItem", steamid: "User" },
	},
	jackpot: {
		collection: "jackpots",
		fields: {
			date: "createdAt",
			end: "endedAt",
			ended: "ended", // tinyint → boolean
			hash: "hash",
			id: "legacyId", // also copied to `round`
			lastdeposit: "lastDepositAt",
			public_seed: "publicSeed",
			server_seed: "serverSeed",
			sum: "sum", // dollars → cents
			// Ended rounds: winner. Running rounds stored the *current leader*
			// (leaks the outcome) — import as null when ended = 0.
			winner: "winnerId", // + winnerSteamId
			winning_factor: "winningFactor", // exact decimal string (it is part of the hash)
		},
		model: "Jackpot",
		refs: { winner: "User" },
	},
	jackpot_item: {
		collection: "jackpot_items",
		fields: {
			date: "createdAt",
			id: "legacyId",
			id_of_item: "bankItemId", // + snapshot via bank.item_id → store_items
			jackpot: "jackpotId",
			steamid: "userId", // + steamId; also aggregated into Jackpot.participants/itemCount
		},
		model: "JackpotItem",
		refs: { id_of_item: "BankItem", jackpot: "Jackpot", steamid: "User" },
	},
} as const;
