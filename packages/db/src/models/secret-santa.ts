// Secret Santa (one event per year): the event with its schedule, the
// players who signed up, the parcels that hold wrapped items, the ban list of
// players who were matched and gave nothing, and the anonymous chat threads.
//
// Items leave `store_inventory` when a gift is wrapped and live in
// `SecretSantaParcel.items` until the parcel is opened, delivered or returned
// (apps/server/src/services/secret-santa/parcels.ts). A row comes back with
// its original `_id`, so one copy can never be in two places.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* --------------------------------- event ---------------------------------- */

export const SANTA_EVENT_STATUSES = ["active", "cancelled"] as const;
export type SantaEventStatus = (typeof SANTA_EVENT_STATUSES)[number];

const santaEventSchema = new Schema(
	{
		cancelledAt: { type: Date },
		/** Staff member who cancelled; absent when the event cancelled itself. */
		cancelledById: { ref: "User", type: ObjectId },
		cancelReason: { type: String },
		/** Confirmation closes; the match job runs. */
		confirmClosesAt: { required: true, type: Date },
		/** The auto-deliver job finished (no wrapped parcel is left). */
		deliveredAt: { type: Date },
		/** Unopened parcels are delivered. */
		deliverAt: { required: true, type: Date },
		/** Re-matched givers can no longer change their gift. */
		finalAt: { required: true, type: Date },
		/** Gift submissions close; grinches are removed and the cycle re-linked. */
		giftDeadlineAt: { required: true, type: Date },
		/** The match job ran. */
		matchedAt: { type: Date },
		/** Each gift item must be worth more than this (credits, cents). */
		minItemValueCents: { min: 0, required: true, type: Number },
		/** One-off notices already sent, by key (`confirm`, `wrapReminder`, `open`). */
		notices: { default: () => new Map(), of: Date, type: Map },
		/** Parcels can be opened. */
		opensAt: { required: true, type: Date },
		/** The deadline job ran. */
		relinkedAt: { type: Date },
		/** Seed of the match shuffle (HMAC nonces, see services/secret-santa/matching.ts). */
		seed: { type: String },
		/** Sign-ups close; confirmation starts. */
		signupClosesAt: { required: true, type: Date },
		signupOpensAt: { required: true, type: Date },
		status: { default: "active", enum: SANTA_EVENT_STATUSES, type: String },
		year: { required: true, type: Number },
	},
	{ collection: "secret_santa_events", timestamps: true }
);
santaEventSchema.index({ year: 1 }, { unique: true });
export const SecretSantaEventModel = defineModel(
	"SecretSantaEvent",
	santaEventSchema
);
export type SecretSantaEvent = InferSchemaType<typeof santaEventSchema>;

/* --------------------------------- entry ---------------------------------- */

export const SANTA_ENTRY_STATES = [
	"joined",
	"confirmed",
	"dropped",
	"matched",
	"grinch",
	"solo",
] as const;

const santaLikeSchema = new Schema(
	{
		kind: { enum: ["category", "item"], required: true, type: String },
		/** A shop category, or a StoreItem id. */
		value: { required: true, type: String },
	},
	{ _id: false }
);

const santaEntrySchema = new Schema(
	{
		confirmedAt: { type: Date },
		eventId: { ref: "SecretSantaEvent", required: true, type: ObjectId },
		likes: { default: () => [], type: [santaLikeSchema] },
		/** Position in the matched cycle (0-based): each player gives to the next. */
		order: { type: Number },
		/** The first recipient, kept when the cycle is re-linked (audit). */
		originalRecipientId: { ref: "User", type: ObjectId },
		/** The player this one gives to. */
		recipientId: { ref: "User", type: ObjectId },
		/** Set when the re-link gave this player another recipient. */
		rematchedAt: { type: Date },
		/**
		 * Bumped inside every wrap/unwrap transaction of this player, and for all
		 * players by the deadline job and by a cancel: the two then conflict in
		 * MongoDB, so a wrap can never slip past a deadline or a cancel.
		 */
		rev: { default: 0, type: Number },
		/** The player who gives to this one. Never sent to this player before they open. */
		santaId: { ref: "User", type: ObjectId },
		state: { default: "joined", enum: SANTA_ENTRY_STATES, type: String },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
		wish: { default: "", type: String },
	},
	{ collection: "secret_santa_entries", timestamps: true }
);
// One entry per player and event; also the viewer's own lookup.
santaEntrySchema.index({ eventId: 1, userId: 1 }, { unique: true });
// Counts and sweeps by state (confirm reminders, matching, staff numbers).
santaEntrySchema.index({ eventId: 1, state: 1, _id: 1 });
export const SecretSantaEntryModel = defineModel(
	"SecretSantaEntry",
	santaEntrySchema
);
export type SecretSantaEntry = InferSchemaType<typeof santaEntrySchema>;

/* --------------------------------- parcel --------------------------------- */

export const SANTA_PARCEL_STATES = ["wrapped", "opened", "returned"] as const;

const santaParcelItemSchema = new Schema(
	{
		/** `_id` of the inventory row that was wrapped; the row is re-created with it. */
		inventoryItemId: { required: true, type: ObjectId },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** InventoryItem.legacyId, carried through. */
		legacyId: { type: Schema.Types.Mixed },
		/** InventoryItem.level, carried through (ITEM_COPY_FIELDS). */
		level: { max: 100, min: 1, type: Number },
		/** InventoryItem.paidPrice, carried through (caps the shop buy-back). */
		paidPrice: { min: 0, type: Number },
		quantity: { default: 1, min: 0, type: Number },
		/** InventoryItem.serial, carried through: the copy's item history goes on. */
		serial: { min: 1, type: Number },
		/** Shop value when wrapped, cents (what the minimum was checked against). */
		valueCents: { default: 0, min: 0, type: Number },
	},
	{ _id: false }
);

const santaParcelSchema = new Schema(
	{
		/** Delivered by the job after the open window, not opened by hand. */
		autoDelivered: { default: false, type: Boolean },
		card: { default: "", type: String },
		eventId: { ref: "SecretSantaEvent", required: true, type: ObjectId },
		items: { default: () => [], type: [santaParcelItemSchema] },
		/**
		 * True while the parcel holds or has delivered a gift (wrapped, opened);
		 * removed when it is returned. The unique index below is on this flag.
		 */
		live: { type: Boolean },
		openedAt: { type: Date },
		paper: { default: "kraft", type: String },
		recipientId: { ref: "User", required: true, type: ObjectId },
		returnedAt: { type: Date },
		/** `unwrapped`, `replaced`, `cancelled` or `solo`. */
		returnedReason: { type: String },
		/** The giver. Never sent to the recipient before they open. */
		santaId: { ref: "User", required: true, type: ObjectId },
		santaSteamId: { required: true, type: String },
		state: { default: "wrapped", enum: SANTA_PARCEL_STATES, type: String },
	},
	{ collection: "secret_santa_parcels", timestamps: true }
);
// One live parcel per giver and event: a second wrap cannot create another.
santaParcelSchema.index(
	{ eventId: 1, santaId: 1 },
	{ partialFilterExpression: { live: true }, unique: true }
);
// The viewer's incoming parcel, and the sweeps over wrapped parcels.
santaParcelSchema.index({ eventId: 1, recipientId: 1, state: 1 });
santaParcelSchema.index({ eventId: 1, state: 1, _id: 1 });
// The viewer's own parcels, newest first (returned ones included).
santaParcelSchema.index({ eventId: 1, santaId: 1, _id: -1 });
export const SecretSantaParcelModel = defineModel(
	"SecretSantaParcel",
	santaParcelSchema
);
export type SecretSantaParcel = InferSchemaType<typeof santaParcelSchema>;

/* ---------------------------------- ban ----------------------------------- */

const santaBanSchema = new Schema(
	{
		eventId: { ref: "SecretSantaEvent", required: true, type: ObjectId },
		expiresAt: { required: true, type: Date },
		liftedAt: { type: Date },
		liftedById: { ref: "User", type: ObjectId },
		liftReason: { type: String },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
		year: { required: true, type: Number },
	},
	{ collection: "secret_santa_bans", timestamps: true }
);
// One ban per player and event (the deadline job can run twice).
santaBanSchema.index({ eventId: 1, userId: 1 }, { unique: true });
// "Is this player banned now?" and the staff list, newest first.
santaBanSchema.index({ userId: 1, expiresAt: -1 });
santaBanSchema.index({ createdAt: -1, _id: -1 });
export const SecretSantaBanModel = defineModel(
	"SecretSantaBan",
	santaBanSchema
);
export type SecretSantaBan = InferSchemaType<typeof santaBanSchema>;

/* --------------------------------- chat ----------------------------------- */

const santaThreadSchema = new Schema(
	{
		/** Set when the pair changed (re-link) or the event was cancelled: read-only. */
		closedAt: { type: Date },
		eventId: { ref: "SecretSantaEvent", required: true, type: ObjectId },
		/** Last "new message" notice per side (one per 10 minutes at most). */
		notifiedRecipientAt: { type: Date },
		notifiedSantaAt: { type: Date },
		recipientId: { ref: "User", required: true, type: ObjectId },
		/** First report; staff may read the thread from then on. */
		reportedAt: { type: Date },
		/** Members who reported it (one report each). */
		reportedBy: { default: () => [], type: [ObjectId] },
		santaId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "secret_santa_threads", timestamps: true }
);
santaThreadSchema.index(
	{ eventId: 1, santaId: 1, recipientId: 1 },
	{ unique: true }
);
santaThreadSchema.index({ eventId: 1, recipientId: 1 });
export const SecretSantaThreadModel = defineModel(
	"SecretSantaThread",
	santaThreadSchema
);
export type SecretSantaThread = InferSchemaType<typeof santaThreadSchema>;

const santaMessageSchema = new Schema(
	{
		authorId: { ref: "User", required: true, type: ObjectId },
		createdAt: { default: () => new Date(), type: Date },
		/** Which side of the thread wrote it. */
		from: { enum: ["santa", "recipient"], required: true, type: String },
		text: { required: true, type: String },
		threadId: { ref: "SecretSantaThread", required: true, type: ObjectId },
	},
	{ collection: "secret_santa_messages", versionKey: false }
);
// A thread's messages in order, and "newer than this id" polling.
santaMessageSchema.index({ threadId: 1, _id: 1 });
export const SecretSantaMessageModel = defineModel(
	"SecretSantaMessage",
	santaMessageSchema
);
export type SecretSantaMessage = InferSchemaType<typeof santaMessageSchema>;
