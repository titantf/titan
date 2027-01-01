// Work package: casino
//
// Casino hub, lottery, break the safe, giveaways.
//
// Money: every `pot` / `price` is integer CENTS (legacy DECIMAL dollars × 100).
// Users: `userId` ObjectId → User (Better Auth), `steamId` SteamID64 string kept
// denormalised for display/lookup. Legacy steamids were Steam3 strings.
// Items a round holds are `BankItem`s (models/items.ts: a copy taken out of
// an inventory), referenced by `bankItemId` with a price snapshot (cents);
// the BankItem carries `locked` + `lockRef`.
import { type InferSchemaType, Schema } from "mongoose";

import { exemptLegacy, legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { hideGuildOnly } from "./social-post-visibility";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* Constants (legacy business rules)                                          */
/* -------------------------------------------------------------------------- */

/** Break the Safe rules (try_key.php / increment_breakthesafe.php / load_breakthesafe.php). */
export const SAFE_RULES = {
	/** Lucky coins per attempt. */
	attemptCost: 5,
	/** A fresh safe starts with $1,000 (DB default of breakthesafe.pot). */
	basePot: 100_000,
	/** Legacy "chance" denominator (entries / 9999 * 100). */
	chanceDenominator: 9999,
	/** Codes 0000..9999. */
	codeSpace: 10_000,
	/** The safe explodes when it reaches $50,000. */
	explodeAt: 5_000_000,
	/** Legacy try_key explodes when pot + $5 >= $50,000. */
	failExplodeMargin: 500,
	/** Every failed attempt adds $3 to the pot. */
	failIncrement: 300,
	/** Cron tick adds rand(50, 100) dollars. */
	tickMax: 10_000,
	tickMin: 5000,
} as const;

/** Lottery rules (buy_ticket.php / load_lottery.php / draw_lottery.php). */
export const LOTTERY_RULES = {
	/** The ticket grid shows 2000 numbers starting after the lowest gap. */
	gridSize: 2000,
	/** Max tickets per request (legacy was unbounded; capped to keep requests small). */
	maxBatch: 10_000,
	/** Items one contribution can add to the pot. The form reads it with the lottery. */
	maxItems: 200,
	/** Ticket numbers are displayed zero-padded to 8 digits → max 99,999,999. */
	maxTicket: 99_999_999,
	/** Lucky coins per ticket. */
	ticketCost: 1,
} as const;

/** Giveaway rules (new_giveaway.php / load_inventory_items_for_giveaway.php). */
export const GIVEAWAY_RULES = {
	/** Allowed durations in seconds (legacy select options). */
	lengths: [
		60, 120, 300, 600, 900, 1800, 2700, 3600, 7200, 10_800, 14_400, 18_000,
		21_600, 43_200, 86_400, 172_800, 259_200, 345_600, 432_000, 518_400,
		604_800, 1_209_600, 1_814_400, 2_629_743, 5_259_487, 7_889_231, 10_518_975,
	] as const,
	/** max entries: 0 (unlimited) .. 99,999,999. */
	maxEntries: 99_999_999,
	/**
	 * Items per giveaway. One transaction holds them all (all or nothing);
	 * 5,000 is tested end to end (giveaway.test.ts) and its item ids (~135 KB)
	 * stay under the API's default 256 KB request body limit.
	 */
	maxItems: 5000,
	maxMessage: 5000,
	maxTitle: 120,
	/** "load more" page size. */
	pageSize: 15,
} as const;

/* -------------------------------------------------------------------------- */
/* CasinoCounter — sequences (round numbers) + legacy `bts_tried` counter.     */
/* -------------------------------------------------------------------------- */
const casinoCounterSchema = new Schema(
	{
		key: { required: true, type: String, unique: true }, // "seq:safe" | "seq:lottery" | "seq:giveaway" | "bts_tried"
		value: { default: 0, type: Number },
	},
	{ collection: "casino_counters", versionKey: false }
);

export const CasinoCounterModel = defineModel(
	"CasinoCounter",
	casinoCounterSchema
);
export type CasinoCounter = InferSchemaType<typeof casinoCounterSchema>;

/* -------------------------------------------------------------------------- */
/* Safe — legacy `breakthesafe`                                                */
/* -------------------------------------------------------------------------- */
export const SAFE_STATUSES = ["active", "unlocked", "exploded"] as const; // ended 0 / 1 / 2
export type SafeStatus = (typeof SAFE_STATUSES)[number];

const safeSchema = new Schema(
	{
		...legacyField, // id
		attemptCount: { default: 0, type: Number }, // COUNT(breakthesafe_entry) (denormalised)
		/** One-off prize staff put on this safe, paid with the pot (cents, #382). */
		bonus: { default: 0, min: 0, type: Number },
		/** 4-digit PIN 0..9999. Secret until the round ends. */
		code: { max: 9999, min: 0, required: true, select: false, type: Number }, // code
		endedAt: { type: Date }, // end
		/** sha256(`${serverSeed}-${publicSeed}-${number}-${code}`) — published at round start. */
		hash: { required: true, type: String }, // hash
		/** Round number shown to users ("the 12th safe"); legacy id. */
		number: { required: true, type: Number }, // id
		pot: { default: SAFE_RULES.basePot, min: 0, type: Number }, // pot ($ → cents)
		/** Five 2-digit numbers 01..99 concatenated. */
		publicSeed: { required: true, type: String }, // public_seed
		/** 16 random bytes hex. Secret until the round ends. */
		serverSeed: { required: true, select: false, type: String }, // server_seed
		startedAt: { default: Date.now, type: Date }, // date
		status: { default: "active", enum: SAFE_STATUSES, type: String }, // ended
		winnerId: { ref: "User", type: ObjectId }, // winner (Steam3 → User)
		winnerSteamId: { type: String }, // winner (SteamID64)
	},
	{ collection: "casino_safes", timestamps: true }
);
safeSchema.plugin(legacyPlugin);
// Three legacy safes (15, 19, 20) were never given seeds.
exemptLegacy(safeSchema, {
	hash: ["required"],
	publicSeed: ["required"],
	serverSeed: ["required"],
});
safeSchema.index({ number: -1 }, { unique: true });
safeSchema.index({ hash: 1 });
// History cursor (NUMBER_DESC): the index ends in _id like the sort.
safeSchema.index({ status: 1, number: -1, _id: -1 });
// At most one active safe at a time.
safeSchema.index(
	{ status: 1 },
	{
		name: "one_active_safe",
		partialFilterExpression: { status: "active" },
		unique: true,
	}
);
safeSchema.index({ winnerId: 1 });

export const SafeModel = defineModel("Safe", safeSchema);
export type Safe = InferSchemaType<typeof safeSchema>;

/* -------------------------------------------------------------------------- */
/* SafeAttempt — legacy `breakthesafe_entry`                                   */
/* -------------------------------------------------------------------------- */
const safeAttemptSchema = new Schema(
	{
		...legacyField, // id
		code: { max: 9999, min: 0, required: true, type: Number }, // code
		createdAt: { default: Date.now, type: Date }, // date
		safeId: { ref: "Safe", required: true, type: ObjectId }, // safe
		steamId: { type: String }, // steamid (SteamID64)
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → User
	},
	{ collection: "casino_safe_attempts", versionKey: false }
);
safeAttemptSchema.plugin(legacyPlugin);
// Each code can only be tried once per safe (legacy keypad hid tried codes;
// enforced here so concurrent tries of the same code cannot both be charged).
safeAttemptSchema.index({ safeId: 1, code: 1 }, { unique: true });
safeAttemptSchema.index({ safeId: 1, _id: -1 });
safeAttemptSchema.index({ userId: 1, createdAt: -1 });

export const SafeAttemptModel = defineModel("SafeAttempt", safeAttemptSchema);
export type SafeAttempt = InferSchemaType<typeof safeAttemptSchema>;

/* -------------------------------------------------------------------------- */
/* Lottery — legacy `lottery`                                                  */
/* -------------------------------------------------------------------------- */
export const LOTTERY_STATUSES = ["open", "drawn"] as const; // ended 0 / >0
export type LotteryStatus = (typeof LOTTERY_STATUSES)[number];

const lotterySchema = new Schema(
	{
		...legacyField, // id
		/** Public seed fixed at creation (provably fair; new — legacy used ORDER BY RAND()). */
		clientSeed: { required: true, type: String },
		/** Scheduled draw (next Sunday 00:00 UTC after creation, `nextUtcWeekday`). */
		drawAt: { required: true, type: Date },
		endedAt: { type: Date }, // end
		itemCount: { default: 0, type: Number },
		/** Set once every player's lucky coins were reset after this draw (legacy UPDATE user SET luckycoins = 0). */
		luckyCoinsResetAt: { type: Date },
		/** When that reset began: a later try leaves the coins earned since then. */
		luckyCoinsResetStartedAt: { type: Date },
		/** Set when the games gave their coins back but a wallet still has to be reset. */
		luckyCoinsReturnedAt: { type: Date },
		number: { required: true, type: Number }, // id
		pot: { default: 0, min: 0, type: Number }, // sum ($ → cents): value of pooled items
		/** Lottery the items rolled over into when nobody bought a ticket. */
		rolledOverTo: { ref: "Lottery", type: ObjectId },
		serverSeed: { required: true, select: false, type: String },
		serverSeedHash: { required: true, type: String },
		startedAt: { default: Date.now, type: Date }, // date
		status: { default: "open", enum: LOTTERY_STATUSES, type: String }, // ended
		ticketCount: { default: 0, type: Number },
		winnerId: { ref: "User", type: ObjectId }, // winner
		winnerSteamId: { type: String }, // winner (SteamID64)
		winningTicket: { type: Number },
	},
	{ collection: "casino_lotteries", timestamps: true }
);
lotterySchema.plugin(legacyPlugin);
// Legacy lotteries were drawn with ORDER BY RAND(): they have no seeds.
exemptLegacy(lotterySchema, {
	clientSeed: ["required"],
	serverSeed: ["required"],
	serverSeedHash: ["required"],
});
lotterySchema.index({ number: -1 }, { unique: true });
// History cursor (NUMBER_DESC): the index ends in _id like the sort.
lotterySchema.index({ status: 1, number: -1, _id: -1 });
lotterySchema.index(
	{ status: 1 },
	{
		name: "one_open_lottery",
		partialFilterExpression: { status: "open" },
		unique: true,
	}
);
lotterySchema.index({ serverSeedHash: 1 });
lotterySchema.index({ winnerId: 1 });

export const LotteryModel = defineModel("Lottery", lotterySchema);
export type Lottery = InferSchemaType<typeof lotterySchema>;

/* -------------------------------------------------------------------------- */
/* LotteryTicket — legacy `lottery_ticket`                                     */
/* -------------------------------------------------------------------------- */
const lotteryTicketSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		lotteryId: { ref: "Lottery", required: true, type: ObjectId }, // lottery
		steamId: { type: String }, // steamid (SteamID64)
		ticket: { min: 1, required: true, type: Number }, // ticket
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → User
	},
	{ collection: "casino_lottery_tickets", versionKey: false }
);
lotteryTicketSchema.plugin(legacyPlugin);
lotteryTicketSchema.index({ lotteryId: 1, ticket: 1 }, { unique: true });
lotteryTicketSchema.index({ lotteryId: 1, userId: 1 });

export const LotteryTicketModel = defineModel(
	"LotteryTicket",
	lotteryTicketSchema
);
export type LotteryTicket = InferSchemaType<typeof lotteryTicketSchema>;

/* -------------------------------------------------------------------------- */
/* LotteryItem — legacy `lottery_item` (pooled items the lottery holds)        */
/* -------------------------------------------------------------------------- */
export const LOTTERY_ITEM_SOURCES = ["contribution", "coinflip"] as const;

const lotteryItemSchema = new Schema(
	{
		...legacyField, // id
		bankItemId: { ref: "BankItem", required: true, type: ObjectId }, // id_of_item → bank.id
		createdAt: { default: Date.now, type: Date }, // date
		lotteryId: { ref: "Lottery", required: true, type: ObjectId }, // lottery
		/** Price snapshot (cents) when pooled. */
		price: { default: 0, min: 0, type: Number },
		/** "coinflip" = house cut skimmed by join_coinflip.php (coinflip package). */
		source: {
			default: "contribution",
			enum: LOTTERY_ITEM_SOURCES,
			type: String,
		},
		steamId: { type: String }, // steamid (contributor, SteamID64)
		userId: { ref: "User", type: ObjectId }, // steamid → User (contributor)
	},
	{ collection: "casino_lottery_items", versionKey: false }
);
lotteryItemSchema.plugin(legacyPlugin);
lotteryItemSchema.index({ lotteryId: 1, price: -1 });
lotteryItemSchema.index({ bankItemId: 1 });

export const LotteryItemModel = defineModel("LotteryItem", lotteryItemSchema);
export type LotteryItem = InferSchemaType<typeof lotteryItemSchema>;

/* -------------------------------------------------------------------------- */
/* Giveaway — legacy `giveaway`                                                */
/* -------------------------------------------------------------------------- */
export const GIVEAWAY_STATUSES = ["active", "ended"] as const; // ended 0 / 1
export type GiveawayStatus = (typeof GIVEAWAY_STATUSES)[number];

const giveawaySchema = new Schema(
	{
		...legacyField, // id
		/** Public seed (provably fair winner pick; new). */
		clientSeed: { required: true, type: String },
		durationSec: { min: 1, required: true, type: Number }, // length
		endedAt: { type: Date }, // end
		/** startedAt + durationSec (indexed for the draw job). */
		endsAt: { required: true, type: Date }, // date + length
		entryCount: { default: 0, type: Number }, // COUNT(giveaway_entry)
		/** True: the items are from the prize pool of the guild (#6339). */
		fromPool: { type: Boolean },
		/** The guild whose members can enter (#6337); only with `guildOnly`. */
		guildId: { ref: "Guild", type: ObjectId },
		/** True, or left out: a giveaway for everyone. Never changes. */
		guildOnly: { type: Boolean },
		hostId: { ref: "User", required: true, type: ObjectId }, // steamid
		hostSteamId: { type: String }, // steamid (SteamID64)
		itemCount: { default: 0, type: Number },
		/** 0 = unlimited. */
		maxEntries: { default: 0, min: 0, type: Number }, // entries
		message: { default: "", type: String }, // message (markdown, rendered + sanitised on read)
		number: { required: true, type: Number }, // id
		pot: { default: 0, min: 0, type: Number }, // sum ($ → cents)
		/** True when nobody won and the items went back to the host, or the pool. */
		returnedToHost: { default: false, type: Boolean },
		serverSeed: { required: true, select: false, type: String },
		serverSeedHash: { required: true, type: String },
		startedAt: { default: Date.now, type: Date }, // date
		status: { default: "active", enum: GIVEAWAY_STATUSES, type: String }, // ended
		title: { required: true, type: String }, // title (plain text)
		winnerId: { ref: "User", type: ObjectId }, // winner
		winnerSteamId: { type: String }, // winner (SteamID64)
	},
	{ collection: "casino_giveaways", timestamps: true }
);
giveawaySchema.plugin(legacyPlugin);
// Legacy giveaways picked winners without seeds.
exemptLegacy(giveawaySchema, {
	clientSeed: ["required"],
	serverSeed: ["required"],
	serverSeedHash: ["required"],
});
giveawaySchema.index({ number: -1 }, { unique: true });
giveawaySchema.index({ status: 1, endsAt: 1 });
// History cursor (NUMBER_DESC): the index ends in _id like the sort.
giveawaySchema.index({ status: 1, number: -1, _id: -1 });
giveawaySchema.index({ hostId: 1, startedAt: -1 });
giveawaySchema.index({ winnerId: 1 });
// A guild's own giveaways: its list, a member who leaves, a guild that ends.
giveawaySchema.index(
	{ guildId: 1, status: 1, endsAt: 1 },
	{ partialFilterExpression: { guildOnly: true } }
);
// Guild-only giveaways are left out of every read that does not ask for them
// (WITH_GUILD_ONLY). Whoever asks checks the reader first.
hideGuildOnly(giveawaySchema);

export const GiveawayModel = defineModel("Giveaway", giveawaySchema);
export type Giveaway = InferSchemaType<typeof giveawaySchema>;

/* -------------------------------------------------------------------------- */
/* GiveawayEntry — legacy `giveaway_entry`                                     */
/* -------------------------------------------------------------------------- */
const giveawayEntrySchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		giveawayId: { ref: "Giveaway", required: true, type: ObjectId }, // giveaway
		/** As on its giveaway: live messages about the row name no giveaway. */
		guildOnly: { type: Boolean },
		steamId: { type: String }, // steamid (SteamID64)
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → User
	},
	{ collection: "casino_giveaway_entries", versionKey: false }
);
giveawayEntrySchema.plugin(legacyPlugin);
giveawayEntrySchema.index({ giveawayId: 1, userId: 1 }, { unique: true });
giveawayEntrySchema.index({ giveawayId: 1, _id: 1 });

export const GiveawayEntryModel = defineModel(
	"GiveawayEntry",
	giveawayEntrySchema
);
export type GiveawayEntry = InferSchemaType<typeof giveawayEntrySchema>;

/* -------------------------------------------------------------------------- */
/* GiveawayItem — legacy `giveaway_item` (items the giveaway holds)            */
/* -------------------------------------------------------------------------- */
const giveawayItemSchema = new Schema(
	{
		...legacyField, // id
		bankItemId: { ref: "BankItem", required: true, type: ObjectId }, // id_of_item → bank.id
		createdAt: { default: Date.now, type: Date }, // date
		giveawayId: { ref: "Giveaway", required: true, type: ObjectId }, // giveaway
		/** As on its giveaway: live messages about the row name no giveaway. */
		guildOnly: { type: Boolean },
		price: { default: 0, min: 0, type: Number }, // price snapshot (cents)
		steamId: { type: String }, // steamid (host, SteamID64)
		userId: { ref: "User", type: ObjectId }, // steamid → User (host)
	},
	{ collection: "casino_giveaway_items", versionKey: false }
);
giveawayItemSchema.plugin(legacyPlugin);
giveawayItemSchema.index({ giveawayId: 1, price: -1 });
giveawayItemSchema.index({ bankItemId: 1 });

export const GiveawayItemModel = defineModel(
	"GiveawayItem",
	giveawayItemSchema
);
export type GiveawayItem = InferSchemaType<typeof giveawayItemSchema>;

export { casinoLegacyTableMap } from "./casino-legacy-map";
