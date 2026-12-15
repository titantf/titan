// Advent calendar (one per year): 25 doors with a UTC day and a reward each,
// and one claim row per door a player has opened.
//
// The claim row is the exactly-once guard: it is inserted in the same
// transaction as the reward (apps/server/src/services/advent/open.ts), and
// `{ year, userId, day }` is unique, so a door pays a player once whatever the
// number of clicks, tabs or retries. Day 0 is the streak keepsake.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

export const ADVENT_PART_KINDS = [
	"credits",
	"gems",
	"luckycoins",
	"item",
	"flair",
	"plus",
] as const;

/**
 * One part of a reward: an amount of a currency, items, a flair unlock, or
 * months of Titan Plus.
 */
const adventRewardPartSchema = new Schema(
	{
		/** Credits in cents, gems, lucky coins, or months of Titan Plus. */
		amount: { min: 1, type: Number },
		/** Flair catalogue id. */
		flairId: { type: String },
		itemId: { ref: "StoreItem", type: ObjectId },
		kind: { enum: ADVENT_PART_KINDS, required: true, type: String },
		/** Copies of `itemId`. */
		quantity: { min: 1, type: Number },
	},
	{ _id: false }
);

const adventDoorSchema = new Schema(
	{
		/** UTC day `YYYY-MM-DD` the door can be opened on. */
		date: { required: true, type: String },
		day: { max: 25, min: 1, required: true, type: Number },
		flavour: { default: "", type: String },
		reward: { default: [], type: [adventRewardPartSchema] },
	},
	{ _id: false }
);

const adventCalendarSchema = new Schema(
	{
		/** The keepsake wall is shown until this moment. */
		closesAt: { required: true, type: Date },
		doors: { default: [], type: [adventDoorSchema] },
		/**
		 * When the calendar went live. Doors dated before this moment's UTC day
		 * are snowed in.
		 */
		liveAt: { required: true, type: Date },
		/**
		 * When the month of Titan Plus was added to the last door of a calendar
		 * stored before that reward existed (services/advent/calendar.ts), so a
		 * staff edit that later takes it out is not undone.
		 */
		plusBonusAt: { type: Date },
		/** The reminder before the last door was sent (once per calendar). */
		reminderSentAt: { type: Date },
		/** Keepsake for opening every door through the last; empty = none. */
		streakReward: { default: [], type: [adventRewardPartSchema] },
		year: { required: true, type: Number },
	},
	{ collection: "advent_calendars", timestamps: true }
);
adventCalendarSchema.index({ year: 1 }, { unique: true });
// The calendar to show: the one whose keepsake wall is still up.
adventCalendarSchema.index({ closesAt: 1 });

export const AdventCalendarModel = defineModel(
	"AdventCalendar",
	adventCalendarSchema
);
export type AdventCalendar = InferSchemaType<typeof adventCalendarSchema>;

export const ADVENT_CLAIM_KINDS = ["door", "snowed", "keepsake"] as const;
export type AdventClaimKind = (typeof ADVENT_CLAIM_KINDS)[number];

const adventClaimSchema = new Schema(
	{
		/** Door number, or 0 for the streak keepsake. */
		day: { max: 25, min: 0, required: true, type: Number },
		/** `door` on its own day, `snowed` dug out later, `keepsake` (day 0). */
		kind: { enum: ADVENT_CLAIM_KINDS, required: true, type: String },
		openedAt: { default: Date.now, immutable: true, type: Date },
		/** What was paid (after the 5 hour rule). */
		paid: { default: [], type: [adventRewardPartSchema] },
		/** True when the 5 hour rule cut the reward down to credits. */
		reduced: { default: false, type: Boolean },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
		/** UTC day `YYYY-MM-DD` of the opening. */
		utcDay: { required: true, type: String },
		year: { required: true, type: Number },
	},
	{ collection: "advent_claims", versionKey: false }
);
// One claim per player and door (and one keepsake): the double-payout guard.
// Also serves "my claims of this calendar" and the per-player count behind the
// reminder before the last door.
adventClaimSchema.index({ year: 1, userId: 1, day: 1 }, { unique: true });

export const AdventClaimModel = defineModel("AdventClaim", adventClaimSchema);
export type AdventClaim = InferSchemaType<typeof adventClaimSchema>;
