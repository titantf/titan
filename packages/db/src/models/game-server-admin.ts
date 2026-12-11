// Game domain models: server-admin — owned by the server-admin game domain
// (docs/game/ARCHITECTURE.md §15.2, §16.1). Legacy tables `welcome` and `file`
// were read by the game plugins only (missing from docs/legacy/schema.json).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* GameWelcome — legacy `welcome` (welcome panel text per `sm_servertype`).    */
/* The row with gamemode "default" is the fallback served in bootstrap.        */
/* -------------------------------------------------------------------------- */
export const GAME_WELCOME_DEFAULT = "default";

const gameWelcomeSchema = new Schema(
	{
		...legacyField, // id
		gamemode: { maxlength: 64, required: true, trim: true, type: String }, // gamemode (sm_servertype)
		message: { default: "", maxlength: 512, type: String }, // message (plain text, manual line breaks)
		updatedBy: { ref: "User", type: ObjectId },
	},
	{ collection: "game_welcomes", timestamps: true }
);
gameWelcomeSchema.plugin(legacyPlugin);
gameWelcomeSchema.index({ gamemode: 1 }, { unique: true });

export const GameWelcomeModel = defineModel("GameWelcome", gameWelcomeSchema);
export type GameWelcome = InferSchemaType<typeof gameWelcomeSchema>;

/* -------------------------------------------------------------------------- */
/* GameContentFile — legacy `file` (download table + precache list).           */
/* -------------------------------------------------------------------------- */
export const GAME_CONTENT_TYPES = [
	"sound",
	"model",
	"material",
	"generic",
] as const;

const gameContentFileSchema = new Schema(
	{
		...legacyField, // id
		download: { default: true, type: Boolean }, // download (1 = AddFileToDownloadsTable)
		enabled: { default: true, type: Boolean }, // new: hide without deleting
		path: { maxlength: 255, required: true, trim: true, type: String }, // path (relative to tf/)
		precache: { default: false, type: Boolean }, // precache (1 = PrecacheSound/PrecacheModel)
		type: { default: "generic", enum: GAME_CONTENT_TYPES, type: String }, // type
	},
	{ collection: "game_content_files", timestamps: true }
);
gameContentFileSchema.plugin(legacyPlugin);
gameContentFileSchema.index({ path: 1 }, { unique: true });
gameContentFileSchema.index({ enabled: 1, path: 1 });

export const GameContentFileModel = defineModel(
	"GameContentFile",
	gameContentFileSchema
);
export type GameContentFile = InferSchemaType<typeof gameContentFileSchema>;

/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling, packages/migrate).     */
/* Both tables were read by the game plugins only, so their columns are taken  */
/* from the legacy plugin SQL (titan/welcome.sp, titan/precache.sp). Raw rows  */
/* are written without Mongoose defaults, hence the `transform`.               */
/* -------------------------------------------------------------------------- */
const legacyFlag = (value: unknown): boolean =>
	value === true || (value !== false && Number(value) > 0);

const legacyContentType = (
	value: unknown
): (typeof GAME_CONTENT_TYPES)[number] => {
	const type = String(value ?? "")
		.trim()
		.toLowerCase();
	return (GAME_CONTENT_TYPES as readonly string[]).includes(type)
		? (type as (typeof GAME_CONTENT_TYPES)[number])
		: "generic";
};

export const gameServerAdminLegacyTableMap = {
	file: {
		collection: "game_content_files",
		fields: {
			download: "download", // tinyint 1 = AddFileToDownloadsTable
			id: "legacyId",
			path: "path",
			precache: "precache", // tinyint 1 = precache ("sound" → PrecacheSound, else PrecacheModel)
			type: "type", // "sound" | "model" | … (unknown → "generic")
		},
		model: "GameContentFile",
		refs: {},
		transform: (doc: Record<string, unknown>) =>
			String(doc.path ?? "").trim() === ""
				? null
				: {
						...doc,
						download: legacyFlag(doc.download ?? 1),
						enabled: true,
						path: String(doc.path).trim(),
						precache: legacyFlag(doc.precache),
						type: legacyContentType(doc.type),
					},
	},
	welcome: {
		collection: "game_welcomes",
		fields: {
			gamemode: "gamemode", // sm_servertype value ("default" = fallback)
			id: "legacyId",
			message: "message",
		},
		model: "GameWelcome",
		refs: {},
		transform: (doc: Record<string, unknown>) =>
			String(doc.gamemode ?? "").trim() === ""
				? null
				: {
						...doc,
						gamemode: String(doc.gamemode).trim(),
						message: String(doc.message ?? ""),
					},
	},
} as const;
