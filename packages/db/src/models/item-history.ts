// Item ownership history and the drops feed (owned by the inventory package).
//
// ItemHistory is append-only: one row per thing that happened to one copy of
// an item, keyed by the copy's permanent `serial` and a per-serial `seq`.
// Only apps/server/src/services/inventory/item-history.ts inserts; the hooks
// below refuse every update and delete.
//
// ItemCounter hands out serials (a running number, one numbering for the
// site). ItemDrop is the public feed of items players received by luck, by
// play or as a gift: a 90 day window (TTL index), not a record of ownership.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";
import { itemOriginSchema } from "./items";

const { ObjectId } = Schema.Types;

export const ITEM_HISTORY_EVENTS = [
	"created",
	"listed",
	"unlisted",
	"sold",
	"traded",
	"won",
	"banked",
	"unbanked",
	"locked",
	"unlocked",
	"used",
	"destroyed",
	"revoked",
	// Gift Wrap (#1351): the copy became a present, and was opened again.
	"wrapped",
	"unwrapped",
] as const;
export type ItemHistoryEvent = (typeof ITEM_HISTORY_EVENTS)[number];

export const ITEM_HISTORY_ORIGINS = [
	"drop",
	"chest",
	"craft",
	"shop",
	"gift",
	"reward",
	"event",
	"staff",
	"refund",
	"import",
	"unknown",
] as const;
export type ItemHistoryOrigin = (typeof ITEM_HISTORY_ORIGINS)[number];

export const ITEM_HISTORY_LOCATIONS = [
	"inventory",
	"bank",
	"market",
	"gone",
] as const;
export type ItemHistoryLocation = (typeof ITEM_HISTORY_LOCATIONS)[number];

const itemHistorySchema = new Schema(
	{
		/** Staff member of a staff grant, or the buyer of a shop gift. */
		actorId: { ref: "User", type: ObjectId },
		/** When it happened. Older than `createdAt` for entries written by the backfill. */
		at: { required: true, type: Date },
		event: { enum: ITEM_HISTORY_EVENTS, required: true, type: String },
		fromUserId: { ref: "User", type: ObjectId },
		/** Owner after the event; null once the copy is gone. */
		holderId: { default: null, ref: "User", type: ObjectId },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** Where the copy is after the event. */
		location: { enum: ITEM_HISTORY_LOCATIONS, required: true, type: String },
		/** True on the entry of a private gift: kept off the drops feed (#1061). */
		offFeed: { type: Boolean },
		/** Only on `created`. */
		origin: { enum: ITEM_HISTORY_ORIGINS, type: String },
		/** Credits (cents) of a market sale or listing. */
		price: { min: 0, type: Number },
		/** Rows that are an old stack (quantity above 1) move as one; absent for single copies. */
		quantity: { min: 0, type: Number },
		/** False for the first entry of a copy that existed before the log. */
		recorded: { default: true, type: Boolean },
		/** What caused it: MarketListing, TradeOffer, ShopPurchase, GameEvent, Coinflip… */
		refId: { type: String },
		refType: { type: String },
		/** Inventory row or held row that carried the copy when this was written. */
		rowId: { type: ObjectId },
		/** 0 for the first entry of a serial, then +1 per entry. */
		seq: { min: 0, required: true, type: Number },
		serial: { min: 1, required: true, type: Number },
		/** The chest, bundle or fragment a copy came out of. */
		sourceItemId: { ref: "StoreItem", type: ObjectId },
		toUserId: { ref: "User", type: ObjectId },
		/** Every player of the entry (from, to, holder): one index answers "this player's history". */
		userIds: { default: [], type: [ObjectId] },
		/** Detail of the event (`listing`, `mysterybox`, `coinflip`, `shop-sell`, `worn-out`…). */
		via: { type: String },
	},
	{
		collection: "item_history",
		timestamps: { createdAt: true, updatedAt: false },
		versionKey: false,
	}
);
// One line of entries per serial. Unique: a retried step cannot be written
// twice, and `seq: 0` existing once makes a serial unique for all time.
itemHistorySchema.index({ serial: 1, seq: -1 }, { unique: true });
// One serial by time (staff tools), one player's history newest first.
itemHistorySchema.index({ serial: 1, at: -1 });
itemHistorySchema.index({ userIds: 1, at: -1, _id: -1 });
// One store item's recent events, per kind of event (point values merge in
// `at` order: "latest sales, trades and wins of any copy").
itemHistorySchema.index({ itemId: 1, event: 1, at: -1, _id: -1 });

/** Thrown by the hooks below: the log only grows. */
export class ItemHistoryAppendOnlyError extends Error {
	constructor(op: string) {
		super(`ItemHistory is append-only: ${op} is refused`);
		this.name = "ItemHistoryAppendOnlyError";
	}
}

const TEST_DB_PREFIX = "hype_test";

const REFUSED_WRITES = [
	"updateOne",
	"updateMany",
	"findOneAndUpdate",
	"replaceOne",
	"findOneAndReplace",
	"deleteOne",
	"findOneAndDelete",
] as const;
for (const op of REFUSED_WRITES) {
	itemHistorySchema.pre(op, function refuseWrite() {
		throw new ItemHistoryAppendOnlyError(op);
	});
}
itemHistorySchema.pre("deleteMany", function refuseDeleteMany() {
	// Test suites reset their own `hype_test*` database with deleteMany({}).
	const wipe = Object.keys(this.getFilter()).length === 0;
	if (wipe && this.model.db.name.startsWith(TEST_DB_PREFIX)) {
		return;
	}
	throw new ItemHistoryAppendOnlyError("deleteMany");
});
itemHistorySchema.pre("save", function refuseResave() {
	if (!this.isNew) {
		throw new ItemHistoryAppendOnlyError("save of a stored entry");
	}
});

export const ItemHistoryModel = defineModel("ItemHistory", itemHistorySchema);
export type ItemHistoryEntry = InferSchemaType<typeof itemHistorySchema>;

/* -------------------------------------------------------------------------- */
/* ItemCounter: the running serial number                                      */
/* -------------------------------------------------------------------------- */
/** `_id` of the serial counter document. */
export const ITEM_SERIAL_COUNTER = "serial";

const itemCounterSchema = new Schema(
	{
		_id: { required: true, type: String },
		/** Highest serial handed out so far. */
		seq: { default: 0, type: Number },
	},
	{ collection: "item_counters", versionKey: false }
);
export const ItemCounterModel = defineModel("ItemCounter", itemCounterSchema);

/* -------------------------------------------------------------------------- */
/* ItemDrop: the public feed (drops, unboxes, crafts, rewards, gifts)          */
/* -------------------------------------------------------------------------- */
/** contracts DROP_HOWS; `gift` is a gift, a giveaway prize or a staff grant (#1061). */
export const ITEM_DROP_HOWS = [
	"drop",
	"unbox",
	"craft",
	"reward",
	"gift",
] as const;
export type ItemDropHow = (typeof ITEM_DROP_HOWS)[number];

/** Feed rows are removed this long after they were written. */
export const ITEM_DROP_TTL_SECONDS = 90 * 24 * 60 * 60;

const itemDropSchema = new Schema(
	{
		/** What the player was doing (`contract`, `quest`, `card-set`…). */
		activity: { type: String },
		/** On `gift` rows: who gave it and how (the copy's origin, itemOriginSchema). */
		gift: { default: undefined, type: itemOriginSchema },
		how: { enum: ITEM_DROP_HOWS, required: true, type: String },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** Copied from the threshold at write time (contracts `isNotableDrop`). */
		notable: { default: false, type: Boolean },
		/**
		 * Never written by the gateway (a private gift writes no row); the read
		 * side leaves out any row that has it (#1061).
		 */
		offFeed: { type: Boolean },
		/** Copied from the store item for filtering. */
		quality: { default: "Common", type: String },
		/** Rank of `quality` in ITEM_QUALITIES (minimum-quality filter). */
		qualityRank: { default: 0, type: Number },
		quantity: { default: 1, min: 1, type: Number },
		/** Set when the row is exactly one copy. */
		serial: { type: Number },
		/** The game server the grant came from; absent for the website. */
		serverId: { ref: "GameServer", type: ObjectId },
		serverMap: { type: String },
		serverName: { type: String },
		/** The chest, bundle or fragment it came out of. */
		sourceItemId: { ref: "StoreItem", type: ObjectId },
		steamId: { type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{
		collection: "item_drops",
		timestamps: { createdAt: true, updatedAt: false },
		versionKey: false,
	}
);
// The river: newest first for any mix of the notable switch, how and
// minimum quality (each is a list of point values, merged in _id order).
itemDropSchema.index({ notable: 1, how: 1, qualityRank: 1, _id: -1 });
// By server, by player, by item.
itemDropSchema.index({ serverId: 1, notable: 1, _id: -1 });
itemDropSchema.index({ userId: 1, notable: 1, _id: -1 });
itemDropSchema.index({ itemId: 1, _id: -1 });
// 90 day window; also serves the "today" and "last 24 hours" summary.
itemDropSchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: ITEM_DROP_TTL_SECONDS }
);

export const ItemDropModel = defineModel("ItemDrop", itemDropSchema);
export type ItemDrop = InferSchemaType<typeof itemDropSchema>;
