// Work package: workshop — publishing of an accepted item (#679): one row
// per submission, written in the accept's transaction and worked off by the
// `workshop-publish` job (apps/server services/workshop/publish). Closing or
// deleting the submission asks the same row for the way back.
// Steps and states: @hype/contracts/workshop-publish.
import {
	SHOP_CURRENCIES,
	type ShopCurrency,
} from "@hype/contracts/shop-currency";
import {
	WORKSHOP_PUBLISH_STATES,
	WORKSHOP_PUBLISH_STEPS,
	type WorkshopPublishState,
	type WorkshopPublishStepId,
} from "@hype/contracts/workshop-publish";
import { Schema, type Types } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

export interface WorkshopPublishStep {
	at: Date | null;
	/** What `price` is in; credits when unset. */
	currency?: ShopCurrency | null;
	message: string;
	/** Credits in cents, or gems, it is for sale at; the shop step's only. */
	price?: number | null;
	state: WorkshopPublishState;
}

export type WorkshopPublishSteps = Record<
	WorkshopPublishStepId,
	WorkshopPublishStep
>;

/** The second file of a Trail or an Emote (#1630). */
export interface WorkshopPublishTexture {
	entryId: Types.ObjectId;
	packOwned: boolean;
	sha256: string;
}

/** The item's own Supply Store offer, while it is closed. */
export interface WorkshopPublishEndedOffer {
	/** The end it opens with; null = none. */
	endsAt: Date | null;
	offerId: Types.ObjectId;
}

/** The item's own battle pass reward, while it is not on the pass. */
export interface WorkshopPublishEndedReward {
	campaignId: Types.ObjectId;
	level: number;
}

/** One row, as `.lean<WorkshopPublishRow>()` reads it. */
export interface WorkshopPublishRow {
	_id: Types.ObjectId;
	attempts: number;
	checkedAt: Date | null;
	/** Unset on rows from before it was kept. */
	endedOffer?: WorkshopPublishEndedOffer | null;
	/** Unset on rows from before it was kept. */
	endedReward?: WorkshopPublishEndedReward | null;
	fastdlAt: Date | null;
	/** Credits when unset: rows from before gem prices. */
	heldCurrency?: ShopCurrency;
	heldPrice: number | null;
	itemId: Types.ObjectId;
	launcherAt: Date | null;
	open: boolean;
	packOwned: boolean;
	path: string;
	/** The media upload its material and texture are made from, or "". */
	picture: string;
	requestedAt: Date;
	retired: boolean;
	sha256: string;
	steps: WorkshopPublishSteps;
	submissionId: Types.ObjectId;
	/** The texture next to the material at `path`. */
	texture: WorkshopPublishTexture | null;
	uploadId: Types.ObjectId | null;
	wanted: "published" | "removed";
}

const stepSchema = new Schema(
	{
		at: { default: null, type: Date },
		currency: { default: null, enum: [...SHOP_CURRENCIES, null], type: String },
		message: { default: "", type: String },
		price: { default: null, min: 0, type: Number },
		state: {
			default: "pending",
			enum: WORKSHOP_PUBLISH_STATES,
			type: String,
		},
	},
	{ _id: false }
);

/** The second file of a Trail or an Emote: its path is the material's, .vtf. */
const textureSchema = new Schema(
	{
		/** Its entry in the game servers' file list (the material has the row's id). */
		entryId: { required: true, type: ObjectId },
		/** The launcher pack's entry for it was added by this row. */
		packOwned: { default: false, type: Boolean },
		sha256: { required: true, type: String },
	},
	{ _id: false }
);

const endedOfferSchema = new Schema(
	{
		endsAt: { default: null, type: Date },
		offerId: { ref: "SupplyOffer", required: true, type: ObjectId },
	},
	{ _id: false }
);

const endedRewardSchema = new Schema(
	{
		campaignId: { ref: "Campaign", required: true, type: ObjectId },
		level: { min: 0, required: true, type: Number },
	},
	{ _id: false }
);

const workshopPublishSchema = new Schema(
	{
		/** Runs since the last request in which a step failed. */
		attempts: { default: 0, min: 0, type: Number },
		/** Last run (the job takes the longest untouched first). */
		checkedAt: { default: null, type: Date },
		/** Closed until the files are out, or by the removal: the shop step opens it. */
		endedOffer: { default: null, type: endedOfferSchema },
		/** Not on the pass until the files are out, or since the removal. */
		endedReward: { default: null, type: endedRewardSchema },
		/** Set before the first write to FastDL: there may be a file to undo. */
		fastdlAt: { default: null, type: Date },
		/** What the price kept back is in (#233). */
		heldCurrency: { default: "credits", enum: SHOP_CURRENCIES, type: String },
		/** Shop price kept back until the file is out; null = nothing kept back. */
		heldPrice: { default: null, min: 0, type: Number },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** Set before the first write to the launcher's bucket. */
		launcherAt: { default: null, type: Date },
		/** Work left for the job. */
		open: { default: true, type: Boolean },
		/** The launcher pack's entry for the file was added by this row. */
		packOwned: { default: false, type: Boolean },
		/** The game file, relative to tf/ ("" = none published here). */
		path: { default: "", type: String },
		/** The picture its sprite is made from (a media upload's id); "" without. */
		picture: { default: "", type: String },
		/** The last accept, removal or retry: a run for an older one stops. */
		requestedAt: { required: true, type: Date },
		/** The removal retired the store item (another accept restores it). */
		retired: { default: false, type: Boolean },
		/** SHA-256 of the game file (the MP3 or the material made from the upload). */
		sha256: { default: "", type: String },
		steps: Object.fromEntries(
			WORKSHOP_PUBLISH_STEPS.map((id) => [
				id,
				{ default: () => ({}), type: stepSchema },
			])
		),
		submissionId: {
			ref: "WorkshopSubmission",
			required: true,
			type: ObjectId,
			unique: true,
		},
		/** The texture next to the material at `path`; null without one. */
		texture: { default: null, type: textureSchema },
		/** The attached sound; null for an item without a file. */
		uploadId: { default: null, ref: "WorkshopUpload", type: ObjectId },
		wanted: {
			default: "published",
			enum: ["published", "removed"],
			type: String,
		},
	},
	{ collection: "workshop_publishes", timestamps: true }
);
// The job's work list.
workshopPublishSchema.index({ open: 1, checkedAt: 1 });

export const WorkshopPublishModel = defineModel(
	"WorkshopPublish",
	workshopPublishSchema
);
