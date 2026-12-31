/**
 * Staff console: plugins admins upload themselves
 * (`/api/servers/admin/plugin-uploads*`, titantf/titan#1749).
 *
 * An upload is one plugin with its files (gamedata, phrases, configs, data).
 * Admins pick templates, game modes or single servers for it.
 * Each of those servers fetches the files on its own within a minute or two
 * (`game/server/plugin_uploads.py`) and loads them at its next map change.
 * Every save is a version; a version that fails to load on a server goes back
 * there to the last one that worked. A plugin a sponsor uploaded for their
 * server is one of these too, once approved. File rules: ./plugin-upload-paths.ts.
 */
import type { StaffServerPlace } from "./staff-server-place";

/** Versions kept per upload; the oldest go first. */
export const PLUGIN_UPLOAD_VERSIONS_KEPT = 50;

/**
 * How an upload stands on one server:
 * - `waiting`: not there yet, or there and waiting for a map change;
 * - `loaded`: SourceMod runs the version of `runs`;
 * - `failed`: it did not load, or the server could not install it;
 * - `off`: one of its plugins is off on that server;
 * - `removing`: taken off the server at its next map change.
 */
export const PLUGIN_UPLOAD_STATES = [
	"waiting",
	"loaded",
	"failed",
	"off",
	"removing",
] as const;
export type PluginUploadServerState = (typeof PLUGIN_UPLOAD_STATES)[number];

export const PLUGIN_UPLOAD_STATE_LABELS: Record<
	PluginUploadServerState,
	string
> = {
	failed: "Failed",
	loaded: "Loaded",
	off: "Switched off",
	removing: "Being removed",
	waiting: "Waiting",
};

/** Where an upload goes: every id is a template, a game mode or a server. */
export interface PluginUploadTargets {
	/** Only on the maps of these game modes, on every server whose template has them. */
	packIds: string[];
	serverIds: string[];
	templateIds: string[];
}

export interface PluginUploadFile {
	/** Relative to the sourcemod folder: `gamedata/rocket.txt`. */
	path: string;
	size: number;
}

/** What one `.smx` says about itself. */
export interface PluginUploadPlugin {
	author: string;
	description: string;
	/** `rocket.smx`. */
	file: string;
	name: string;
	version: string;
}

export interface PluginUploadVersion {
	/** When it was uploaded. */
	at: string;
	author: string;
	files: PluginUploadFile[];
	name: string;
	/** 1, 2, 3: Titan's own count of the uploads. */
	number: number;
	plugins: PluginUploadPlugin[];
	/** The plugin's own version text; "" when it has none. */
	version: string;
}

export interface PluginUploadServer extends StaffServerPlace {
	id: string;
	/** Why it failed, or what it waits for; "" when there is nothing to say. */
	message: string;
	/** Runs only on maps of its game modes on this server. */
	modeOnly: boolean;
	/** The version that runs there now; null when none does. */
	runs: number | null;
	/** Last word from the server about its uploads; null = never. */
	seenAt: string | null;
	state: PluginUploadServerState;
	/** The version this server should run; null when every one failed. */
	wants: number | null;
	/** It went back on its own: the version staff picked failed here. */
	wentBack: boolean;
}

export interface PluginUploadSummary {
	author: string;
	/** Servers per state. */
	counts: Record<PluginUploadServerState, number>;
	id: string;
	name: string;
	/** The version staff picked. */
	number: number;
	plugins: string[];
	/** True once removed; the versions stay and it can be put back. */
	removed: boolean;
	/** Goes up with every change; a save sends the one it saw. */
	revision: number;
	/**
	 * It came from the sponsor of a server: it stays on that one server, and
	 * leaves it when the sponsorship ends (./sponsored-plugin-uploads).
	 */
	sponsored: boolean;
	targets: PluginUploadTargets;
	updatedAt: string;
	version: string;
}

export interface PluginUploadDetail extends PluginUploadSummary {
	servers: PluginUploadServer[];
	/** Newest first. */
	versions: PluginUploadVersion[];
}

/** What the pickers offer. */
export interface PluginUploadOptions {
	packs: { id: string; name: string; serverIds: string[] }[];
	servers: (StaffServerPlace & { id: string })[];
	templates: { id: string; name: string; serverIds: string[] }[];
}

export interface PluginUploadList {
	items: PluginUploadSummary[];
	options: PluginUploadOptions;
}

export type PluginUploadMissingKind =
	"extension" | "gamedata" | "library" | "phrases";

/** The preview: what an upload holds and does, before anything is saved. */
export interface PluginUploadCheck {
	author: string;
	/** The upload this is a new version of; null = a new plugin. */
	existing: {
		id: string;
		name: string;
		number: number;
		revision: number;
		targets: PluginUploadTargets;
		version: string;
	} | null;
	files: {
		/** As it was sent. */
		name: string;
		path: string | null;
		problem: string | null;
		size: number;
		skipped: string | null;
	}[];
	/**
	 * Files of the current version that are not in this upload. They stay in the
	 * new version unless the admin drops them.
	 */
	kept: PluginUploadFile[];
	/** Things a server may lack. They warn; they do not stop the save. */
	missing: { kind: PluginUploadMissingKind; name: string; text: string }[];
	name: string;
	/** True when it can be saved. */
	ok: boolean;
	plugins: PluginUploadPlugin[];
	/** Reasons it cannot be saved, for the upload as a whole. */
	problems: string[];
	/** Plugin files that already run on servers, in words. */
	replaces: string[];
	version: string;
}

export const emptyTargets = (): PluginUploadTargets => ({
	packIds: [],
	serverIds: [],
	templateIds: [],
});

/** The servers a choice reaches, by the options of the list. */
export function serversOfTargets(
	targets: PluginUploadTargets,
	options: Pick<PluginUploadOptions, "packs" | "templates">
): string[] {
	const out = new Set(targets.serverIds);
	for (const template of options.templates) {
		if (targets.templateIds.includes(template.id)) {
			for (const id of template.serverIds) {
				out.add(id);
			}
		}
	}
	for (const pack of options.packs) {
		if (targets.packIds.includes(pack.id)) {
			for (const id of pack.serverIds) {
				out.add(id);
			}
		}
	}
	return [...out];
}
