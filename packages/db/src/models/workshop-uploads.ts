// Work package: workshop — the Item Designer: uploaded sounds and what a
// player designed for a submission.
//
// A sound is uploaded first (`WorkshopUpload`, bytes in the storage driver
// under the record's id) and attached to a submission when it is created.
// `WorkshopDesign` holds the designed item of a submission (kind, tag text,
// dye colours, the attached sound): one per submission, next to its images,
// stats and changelogs.
import { DESIGNER_KIND_IDS } from "@hype/contracts/workshop-designer-kinds";
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* WorkshopUpload — one cut sound (mono 16 bit PCM WAV) of a player.           */
/* -------------------------------------------------------------------------- */
const workshopUploadSchema = new Schema(
	{
		/** When it was attached to `submissionId`. */
		attachedAt: { default: null, type: Date },
		/** Size of the WAV file in bytes. */
		bytes: { min: 0, required: true, type: Number },
		createdAt: { default: Date.now, type: Date },
		/**
		 * Set while a removal is under way (sweep, cap, staff): the bytes are
		 * deleted next, then the record. A staff removal keeps the record and
		 * clears this and `storedAt` instead. A claimed upload is never served
		 * or attached.
		 */
		deletedAt: { default: null, type: Date },
		durationMs: { min: 0, required: true, type: Number },
		/** Designer kind it was cut for (its maximum length was checked). */
		kind: { enum: DESIGNER_KIND_IDS, required: true, type: String },
		/** The uploader. */
		ownerId: { ref: "User", required: true, type: ObjectId },
		/** Staff removal: when, by whom and why. The record stays for the audit. */
		removedAt: { default: null, type: Date },
		removedById: { default: null, ref: "User", type: ObjectId },
		removedReason: { default: "", type: String },
		sampleRate: { required: true, type: Number },
		/** Hex digest of the file. */
		sha256: { required: true, type: String },
		/** Denormalized SteamID64 of the uploader. */
		steamId: { type: String },
		/** Set once the bytes are in storage; only then is it served or attached. */
		storedAt: { default: null, type: Date },
		/** The submission that uses it; null until attached. */
		submissionId: { default: null, ref: "WorkshopSubmission", type: ObjectId },
	},
	{ collection: "workshop_uploads", versionKey: false }
);
// A player's unattached uploads (the cap, the oldest one, the same file again).
workshopUploadSchema.index({ ownerId: 1, submissionId: 1, createdAt: 1 });
// The sound of a submission; the sweep of unattached uploads by age.
workshopUploadSchema.index({ submissionId: 1, createdAt: 1 });
// Removals a crash left half done: the sweep finishes them (a date range,
// so the nulls of every other upload are not read).
workshopUploadSchema.index({ deletedAt: 1 });

export const WorkshopUploadModel = defineModel(
	"WorkshopUpload",
	workshopUploadSchema
);
export type WorkshopUpload = InferSchemaType<typeof workshopUploadSchema>;

/* -------------------------------------------------------------------------- */
/* WorkshopDesign — the designed item of a submission.                         */
/* -------------------------------------------------------------------------- */
const workshopDesignSchema = new Schema(
	{
		/** The one colour of a Name Tag, a Chat Dye or a text kind. 6 hex digits. */
		color: { default: "", type: String },
		createdAt: { default: Date.now, type: Date },
		/** Name Dye: the name's colour on BLU. */
		dyeBlu: { default: "", type: String },
		/** Name Dye: the name's colour on RED. */
		dyeRed: { default: "", type: String },
		/** Length of the attached sound. */
		durationMs: { default: 0, min: 0, type: Number },
		kind: { enum: DESIGNER_KIND_IDS, required: true, type: String },
		/** File name of the sound in the game, without `.mp3`. */
		soundName: { default: "", type: String },
		/** Name Tag: shown after the name (the `*` of the item name). */
		tagAfterName: { default: false, type: Boolean },
		/**
		 * Name Tag: the text with its `#rrggbb` codes, without the `*`. Text
		 * kinds (Hud Title, Join Message…): their one line of plain text.
		 */
		tagText: { default: "", type: String },
		/** The attached sound (`WorkshopUpload`). */
		uploadId: { default: null, ref: "WorkshopUpload", type: ObjectId },
		workshopId: {
			ref: "WorkshopSubmission",
			required: true,
			type: ObjectId,
		},
	},
	{ collection: "workshop_designs", versionKey: false }
);
// One design per submission (the detail page reads it by submission).
workshopDesignSchema.index({ workshopId: 1 }, { unique: true });

export const WorkshopDesignModel = defineModel(
	"WorkshopDesign",
	workshopDesignSchema
);
export type WorkshopDesign = InferSchemaType<typeof workshopDesignSchema>;
