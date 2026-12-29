// Work package: gallery submissions (players send screenshots to the
// titan.tf/weare wall or to a map's gallery; staff decide at /admin/gallery).
//
// GallerySubmission: one screenshot sent in. The cleaned file (WebP, no
// metadata) waits in the private pending bucket until staff decide:
//   pending → accepting (staff claimed it, files being written) → accepted
//   pending → rejected
// "accepting" holds a lease (`claimedAt`): a failed accept goes back to
// pending, a stale one may be claimed again. A decision is final.
//
// A video (#1141) is a row of its still with `video` set; the mp4 waits beside
// the still. While it is being sent it is a GalleryVideoUpload
// (./gallery-video-uploads.ts) with the id the submission gets.
//
// GallerySubmitBan: players staff stopped from submitting.
import { GALLERY_PLACES } from "@hype/contracts/gallery-submissions";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

export const GALLERY_SUBMISSION_STATES = [
	"pending",
	"accepting",
	"accepted",
	"rejected",
] as const;

const gallerySubmissionSchema = new Schema(
	{
		/** Pixels and bytes of the stored (cleaned) WebP. */
		bytes: { min: 0, required: true, type: Number },
		caption: { maxlength: 300, type: String },
		claimedAt: { type: Date },
		decidedAt: { type: Date },
		decidedById: { ref: "User", type: ObjectId },
		/** The upload's file name as sent (Steam names carry the time taken). */
		fileName: { default: "", maxlength: 200, type: String },
		/** The GalleryImage made from it (accepted). */
		galleryImageId: { ref: "GalleryImage", type: ObjectId },
		/** Its key in the gallery: the start of the MD5 of the stored file. */
		galleryKey: { match: /^[0-9a-f]{12}$/, required: true, type: String },
		height: { min: 1, required: true, type: Number },
		map: { maxlength: 128, type: String },
		/** Where it goes; rows from before map galleries: the wall. */
		place: { default: "wall", enum: GALLERY_PLACES, type: String },
		rejectNote: { maxlength: 300, type: String },
		rejectReason: { type: String },
		/** The wall names the player under the picture. */
		showName: { default: true, type: Boolean },
		/** sha256 of the bytes as uploaded (the same file twice). */
		sha256: { match: /^[0-9a-f]{64}$/, required: true, type: String },
		status: {
			default: "pending",
			enum: GALLERY_SUBMISSION_STATES,
			required: true,
			type: String,
		},
		steamId: { type: String },
		/** Set once the file is in the pending bucket. */
		storedAt: { type: Date },
		/** Accepted, and later taken off the wall or out of the gallery. */
		takenDownAt: { type: Date },
		/** When it was taken: the Steam file name's time, else the upload. */
		takenAt: { required: true, type: Date },
		userId: { ref: "User", required: true, type: ObjectId },
		/** Set on a video: the picture above is its still. */
		video: {
			type: new Schema(
				{
					bytes: { min: 1, required: true, type: Number },
					seconds: { min: 0, type: Number },
				},
				{ _id: false }
			),
		},
		width: { min: 1, required: true, type: Number },
		/** The year it was taken; rows from before the tag: that of `takenAt`. */
		year: { type: Number },
	},
	{
		collection: "gallery_submissions",
		timestamps: { createdAt: true, updatedAt: false },
		versionKey: false,
	}
);
// "My submissions", the daily limit and the staff "history" filter.
gallerySubmissionSchema.index({ userId: 1, createdAt: -1, _id: -1 });
// The staff queue per status, oldest pending first.
gallerySubmissionSchema.index({ status: 1, createdAt: 1, _id: 1 });
// The same file sent in again by the same player.
gallerySubmissionSchema.index({ userId: 1, sha256: 1 });

export const GallerySubmissionModel = defineModel(
	"GallerySubmission",
	gallerySubmissionSchema
);
export type GallerySubmissionDoc = InferSchemaType<
	typeof gallerySubmissionSchema
>;

const gallerySubmitBanSchema = new Schema(
	{
		byId: { ref: "User", required: true, type: ObjectId },
		reason: { maxlength: 300, required: true, type: String },
		/** Finds the ban again when the player comes back after a deletion. */
		steamId: { type: String },
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
	},
	{
		collection: "gallery_submit_bans",
		timestamps: { createdAt: true, updatedAt: false },
		versionKey: false,
	}
);
gallerySubmitBanSchema.index({ steamId: 1 }, { sparse: true });

export const GallerySubmitBanModel = defineModel(
	"GallerySubmitBan",
	gallerySubmitBanSchema
);
export type GallerySubmitBanDoc = InferSchemaType<
	typeof gallerySubmitBanSchema
>;
