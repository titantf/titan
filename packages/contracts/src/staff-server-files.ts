/**
 * Staff console: the files one game server has besides its plugins
 * (`GET /api/servers/admin/plugins/:id/files`, titantf/titan#1076). A server
 * reports them once per map (`POST /api/game/v1/plugins/files`): names, sizes
 * and times, never contents. Response types only; the rules live in
 * `@hype/game-contract` (domains/server-files.ts).
 */
import type { StaffServerPlace } from "./staff-server-place";

/** What a file is, by its folder. */
export type ServerFileKind =
	"cfg" | "configs" | "data" | "extensions" | "gamedata" | "translations";

export const SERVER_FILE_KIND_LABELS: Record<ServerFileKind, string> = {
	cfg: "Server settings",
	configs: "Configs",
	data: "Data",
	extensions: "Extensions",
	gamedata: "Gamedata",
	translations: "Phrases",
};

/**
 * Who puts the file there: an upload of the panel, Titan's releases or
 * SourceMod, or somebody or something on the server itself.
 */
export type ServerFileOrigin = "server" | "titan" | "upload";

/**
 * `here`: on the server. For a file of an upload also `different` (the server
 * has another size) and `missing` (the server does not have it yet).
 */
export type ServerFileState = "different" | "here" | "missing";

export interface ServerFile {
	/** Null: missing. */
	changedAt: string | null;
	kind: ServerFileKind;
	/** Phrases: the languages that also have this file. */
	languages: string[];
	origin: ServerFileOrigin;
	/** Below `addons/sourcemod/`; a `cfg/` path is below the game folder. */
	path: string;
	/** Bytes, as the upload has it when the file is missing. */
	size: number;
	state: ServerFileState;
	/** The upload it comes from. */
	upload: { id: string; name: string } | null;
}

export interface ServerFileList {
	files: ServerFile[];
	/** Files the server left out of its report. */
	more: number;
	/** Null: the server has not reported its files yet. */
	reportedAt: string | null;
	server: StaffServerPlace & { id: string };
}
