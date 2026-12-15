// Birthday gifts between friends (apps/server/src/services/birthday-gifts).
// A `BirthdayGift` is the log of one gift: who sent it to whom for which
// birthday, what was inside, the wrap and note, and what became of it. Items
// leave the sender's `store_inventory` when the gift is wrapped and live in
// `items` until it is opened (to the receiver) or returned (to the sender);
// the item gateway re-creates each row with its original `_id`. Gifts carry
// items only, never currency.
//
// `BirthdayAlert` remembers which friend was told "It's X's birthday" for
// which birthday, so the hourly alert job tells each friend once a year.
import {
	BIRTHDAY_GIFT_RETURN_REASONS,
	BIRTHDAY_GIFT_STATES,
	BIRTHDAY_WRAPS,
	DEFAULT_BIRTHDAY_WRAP,
} from "@hype/contracts/birthday-gifts";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";
import { parcelItemSchema } from "./parcel-parts";

const { ObjectId } = Schema.Types;

const birthdayGiftSchema = new Schema(
	{
		/**
		 * Calendar year in which the birthday this gift is for started (the
		 * receiver's time zone). Never a birth year.
		 */
		birthdayYear: { required: true, type: Number },
		/** The copies inside, as the item gateway took them. */
		items: { default: () => [], type: [parcelItemSchema] },
		note: { default: "", type: String },
		openedAt: { type: Date },
		receiverId: { ref: "User", required: true, type: ObjectId },
		receiverSteamId: { required: true, type: String },
		returnedAt: { type: Date },
		/** Staff member who returned it (reason `staff`). */
		returnedById: { ref: "User", type: ObjectId },
		returnedReason: { enum: BIRTHDAY_GIFT_RETURN_REASONS, type: String },
		/** Staff member's written reason. */
		returnedNote: { type: String },
		senderId: { ref: "User", required: true, type: ObjectId },
		senderSteamId: { required: true, type: String },
		state: {
			default: "wrapped",
			enum: BIRTHDAY_GIFT_STATES,
			type: String,
		},
		wrap: {
			default: DEFAULT_BIRTHDAY_WRAP,
			enum: BIRTHDAY_WRAPS,
			type: String,
		},
	},
	{ collection: "birthday_gifts", timestamps: true }
);
// One gift per sender, receiver and birthday: a second send cannot create another.
birthdayGiftSchema.index(
	{ senderId: 1, receiverId: 1, birthdayYear: 1 },
	{ unique: true }
);
// The receiver's presents and the sender's sent list, newest first (cursor on _id).
birthdayGiftSchema.index({ receiverId: 1, _id: -1 });
birthdayGiftSchema.index({ senderId: 1, _id: -1 });
// Staff log and the sweep over wrapped gifts.
birthdayGiftSchema.index({ state: 1, _id: -1 });
export const BirthdayGiftModel = defineModel(
	"BirthdayGift",
	birthdayGiftSchema
);
export type BirthdayGiftDoc = InferSchemaType<typeof birthdayGiftSchema>;

const birthdayAlertSchema = new Schema(
	{
		/** Whose birthday it is. */
		birthdayUserId: { ref: "User", required: true, type: ObjectId },
		/** As BirthdayGift.birthdayYear. */
		birthdayYear: { required: true, type: Number },
		/** The friend who was told. */
		friendId: { ref: "User", required: true, type: ObjectId },
		sentAt: { required: true, type: Date },
	},
	{ collection: "birthday_alerts" }
);
// Each friend hears about each birthday once.
birthdayAlertSchema.index(
	{ birthdayUserId: 1, birthdayYear: 1, friendId: 1 },
	{ unique: true }
);
// Old rows are only a dedupe key: drop them after 400 days.
birthdayAlertSchema.index({ sentAt: 1 }, { expireAfterSeconds: 400 * 86_400 });
export const BirthdayAlertModel = defineModel(
	"BirthdayAlert",
	birthdayAlertSchema
);
