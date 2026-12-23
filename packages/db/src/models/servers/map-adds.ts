// Maps staff add from the portal (titantf/titan#1489): what was asked, the
// files, and the state of every step and server. The `map-adds` job works off
// the open rows. Steps and texts: @hype/contracts/staff-map-adds.
import {
	MAP_ADD_SERVER_STATES,
	MAP_ADD_SOURCES,
	MAP_ADD_STATES,
	MAP_FILE_KINDS,
} from "@hype/contracts/staff-map-adds";
import { Schema, type Types } from "mongoose";

import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;
type Id = Types.ObjectId;

const step = () => ({
	default: () => ({}),
	type: new Schema(
		{
			at: { default: null, type: Date },
			message: { default: "", maxlength: 400, type: String },
			state: { default: "pending", enum: MAP_ADD_STATES, type: String },
		},
		{ _id: false }
	),
});

const mapAddSchema = new Schema(
	{
		actor: {
			required: true,
			type: new Schema(
				{
					id: { required: true, type: String },
					name: { default: "", type: String },
					steamId: { default: null, type: String },
				},
				{ _id: false }
			),
		},
		/** Runs with a failed step since the last request. */
		attempts: { default: 0, type: Number },
		checkedAt: { default: null, type: Date },
		files: {
			default: [],
			type: [
				new Schema(
					{
						/** Parts that are in the private bucket. */
						got: { default: [], type: [Number] },
						kind: { enum: MAP_FILE_KINDS, required: true, type: String },
						name: { maxlength: 80, required: true, type: String },
						/** Of the file itself, once it is checked. */
						sha256: { default: "", type: String },
						size: { min: 0, required: true, type: Number },
					},
					{ _id: false }
				),
			],
		},
		map: { maxlength: 63, required: true, type: String },
		/** The job has something to do. */
		open: { default: false, type: Boolean },
		poolIds: { default: [], ref: "MapPool", type: [ObjectId] },
		/**
		 * When staff started or retried it; null while its files are still on
		 * their way. A run that sees another value stops writing.
		 */
		requestedAt: { default: null, type: Date },
		/** Picked one by one; `servers` has those of the templates too. */
		serverIds: { default: [], ref: "GameServer", type: [ObjectId] },
		servers: {
			default: [],
			type: [
				new Schema(
					{
						commandId: { default: null, type: ObjectId },
						message: { default: "", maxlength: 400, type: String },
						serverId: { ref: "GameServer", required: true, type: ObjectId },
						state: {
							default: "pending",
							enum: MAP_ADD_SERVER_STATES,
							type: String,
						},
						/** How often it was asked. */
						tries: { default: 0, type: Number },
					},
					{ _id: false }
				),
			],
		},
		source: { enum: MAP_ADD_SOURCES, required: true, type: String },
		steps: {
			default: () => ({}),
			type: new Schema(
				{
					check: step(),
					fetch: step(),
					pools: step(),
					record: step(),
					servers: step(),
					store: step(),
				},
				{ _id: false }
			),
		},
		templateIds: { default: [], ref: "ServerTemplate", type: [ObjectId] },
		title: { default: "", maxlength: 200, type: String },
		workshopId: { default: null, type: String },
	},
	{ collection: "server_map_adds", timestamps: true, versionKey: false }
);
mapAddSchema.index({ open: 1, checkedAt: 1 });
mapAddSchema.index({ createdAt: -1 });

export const MapAddModel = defineModel("MapAdd", mapAddSchema);

type StepId = "check" | "fetch" | "pools" | "record" | "servers" | "store";

/** A stored add, as `lean()` reads it. */
export interface MapAddRow {
	_id: Id;
	actor: { id: string; name: string; steamId: string | null };
	attempts: number;
	checkedAt: Date | null;
	createdAt: Date;
	files: {
		got: number[];
		kind: (typeof MAP_FILE_KINDS)[number];
		name: string;
		sha256: string;
		size: number;
	}[];
	map: string;
	open: boolean;
	poolIds: Id[];
	requestedAt: Date | null;
	serverIds: Id[];
	servers: {
		commandId: Id | null;
		message: string;
		serverId: Id;
		state: (typeof MAP_ADD_SERVER_STATES)[number];
		tries: number;
	}[];
	source: (typeof MAP_ADD_SOURCES)[number];
	steps: Record<
		StepId,
		{ at: Date | null; message: string; state: (typeof MAP_ADD_STATES)[number] }
	>;
	templateIds: Id[];
	title: string;
	workshopId: string | null;
}
