// Server maps: legacy `newmaps` (recently added maps) and map requests.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* NewMap - legacy `newmaps` (recently added maps / Maps Center).              */
/* -------------------------------------------------------------------------- */
const newMapSchema = new Schema(
	{
		addedAt: { default: Date.now, type: Date }, // date
		map: { maxlength: 128, required: true, trim: true, type: String }, // map
		thumbnailUrl: { default: "", type: String }, // new (legacy guessed from assets/images/maps)
	},
	{ collection: "new_maps", versionKey: false }
);
newMapSchema.index({ addedAt: -1, map: 1 });
newMapSchema.index({ map: 1 });

export const NewMapModel = defineModel("NewMap", newMapSchema);
export type NewMap = InferSchemaType<typeof newMapSchema>;

/* -------------------------------------------------------------------------- */
/* MapRequest - new. Legacy maps.php inserted a `support_ticket` row with      */
/* category "Map Request (<type>)"; kept as its own collection here.          */
/* -------------------------------------------------------------------------- */
export const MAP_REQUEST_TYPES = [
	"Map Addition",
	"Map Update",
	"Map Removal",
] as const;
export const MAP_REQUEST_STATUSES = [
	"open",
	"accepted",
	"rejected",
	"done",
] as const;

const mapRequestSchema = new Schema(
	{
		link: { default: "", type: String }, // map_link
		mapName: { maxlength: 128, required: true, type: String }, // map_name (ticket subject)
		reason: { maxlength: 2000, required: true, type: String }, // map_reason
		reviewedAt: { type: Date },
		reviewedBy: { ref: "User", type: ObjectId },
		reviewNote: { default: "", maxlength: 1000, type: String },
		status: { default: "open", enum: MAP_REQUEST_STATUSES, type: String },
		steamId: { required: true, type: String },
		type: { enum: MAP_REQUEST_TYPES, required: true, type: String }, // map_type
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "map_requests", timestamps: true }
);
mapRequestSchema.index({ status: 1, createdAt: -1 });
mapRequestSchema.index({ userId: 1, createdAt: -1 });

export const MapRequestModel = defineModel("MapRequest", mapRequestSchema);
export type MapRequest = InferSchemaType<typeof mapRequestSchema>;
