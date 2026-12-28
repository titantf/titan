/**
 * SourceMod plugins the owner and co-admins of a sponsored server upload
 * (`/api/servers/sponsored/:id/plugins*`, titantf/titan#672): each .smx with
 * its .sp source. Staff read the source and approve or refuse
 * (`/api/servers/admin/sponsored-plugins*`). An approved plugin becomes a
 * plugin upload of staff (./staff-plugin-uploads) for that one server.
 * No zod here: the web pages import this file to check the files before
 * anything is sent.
 */
import {
	PLUGIN_UPLOAD_MAX_BYTES,
	PLUGIN_UPLOAD_MAX_FILES,
	PLUGIN_UPLOAD_TEXT_MAX_BYTES,
	placeUpload,
} from "./plugin-upload-paths";
import type { SponsoredRole } from "./sponsored-server-panel";
import type { PluginUploadPlugin } from "./staff-plugin-uploads";
import type { StaffServerPlace } from "./staff-server-place";

export const SPONSORED_PLUGIN_REVIEW_PATH =
	"/api/servers/admin/sponsored-plugins";
/** One path for every server, so the API can let it take a bigger body. */
export const SPONSORED_PLUGIN_UPLOAD_PATH =
	"/api/servers/sponsored/plugin-upload";

/** Most plugins of one server that wait for staff. */
export const SPONSORED_PLUGINS_OPEN_MAX = 3;
export const SPONSORED_PLUGIN_REASON_MIN = 3;
export const SPONSORED_PLUGIN_REASON_MAX = 500;
/** Longest name of a sent file, with its folders. */
export const SPONSORED_PLUGIN_NAME_MAX = 200;

/** What staff must know before they approve. Shown next to the source. */
export const SPONSORED_PLUGIN_SOURCE_NOTE =
	"The automatic check does not prove that the .smx was built from this source. Build it yourself and compare when in doubt.";

/** waiting: checked, staff decide. */
export const SPONSORED_PLUGIN_STATES = [
	"waiting",
	"approved",
	"refused",
] as const;
export type SponsoredPluginState = (typeof SPONSORED_PLUGIN_STATES)[number];

/**
 * How an approved plugin is on the server. removed: the owner, a co-admin or
 * staff took it off, or the sponsorship ended. replaced: another version of it
 * is in use.
 */
export const SPONSORED_PLUGIN_ROLLOUTS = [
	"waiting",
	"loaded",
	"failed",
	"off",
	"removed",
	"replaced",
] as const;
export type SponsoredPluginRollout = (typeof SPONSORED_PLUGIN_ROLLOUTS)[number];

/** plugin: a .smx. source: .sp and .inc, for staff only. file: the rest. */
export const SPONSORED_PLUGIN_FILE_KINDS = [
	"plugin",
	"source",
	"file",
] as const;
export type SponsoredPluginFileKind =
	(typeof SPONSORED_PLUGIN_FILE_KINDS)[number];

export interface SponsoredPluginFile {
	kind: SponsoredPluginFileKind;
	/** As it was sent, with its folders. */
	name: string;
	/** Where it goes on the server; null for source. */
	path: string | null;
	size: number;
}

export interface SponsoredPlugin {
	createdAt: string;
	decidedAt: string | null;
	files: SponsoredPluginFile[];
	id: string;
	/** Why it did not load, in the words of SourceMod; "" otherwise. */
	message: string;
	name: string;
	/** Why it was refused; "" otherwise. */
	reason: string;
	/** Of an approved plugin; null before. */
	rollout: SponsoredPluginRollout | null;
	state: SponsoredPluginState;
	uploadedBy: string;
	/** The plugin's own version text; "" when it has none. */
	version: string;
}

export interface SponsoredPluginList {
	/** Newest first. */
	items: SponsoredPlugin[];
}

/** A plugin as staff see it. */
export interface SponsoredPluginReview {
	author: string;
	createdAt: string;
	decidedAt: string | null;
	/** Who decided; "" while it waits. */
	decidedBy: string;
	files: SponsoredPluginFile[];
	id: string;
	name: string;
	plugins: PluginUploadPlugin[];
	reason: string;
	/** Null when the server is no longer in the registry. */
	server: (StaffServerPlace & { id: string }) | null;
	state: SponsoredPluginState;
	uploadedBy: { name: string; role: SponsoredRole; steamId: string };
	/** The plugin upload it became; null before it was approved. */
	uploadId: string | null;
	version: string;
	/** Found by the automatic check: what may be missing, what it replaces. */
	warnings: string[];
}

export interface SponsoredPluginReviewList {
	/** Those that wait, oldest first, then the last ones decided. */
	items: SponsoredPluginReview[];
}

/** One source file as text. */
export interface SponsoredPluginSource {
	name: string;
	text: string;
}

export interface SponsoredPluginPlan {
	files: { kind: SponsoredPluginFileKind; name: string; size: number }[];
	/** Notes and licences: not sent, nobody needs them on a server. */
	leftOut: string[];
	/** Why this cannot be sent; null when it can. */
	problem: string | null;
}

const SMX_RE = /\.smx$/i;
const SP_RE = /\.sp$/i;
const SOURCE_RE = /\.(?:sp|inc)$/i;
/** Control characters, and those that turn or hide the text around them. */
const HIDDEN_RE = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

/** "scripting/Rocket.sp" and "rocket.smx" are both "rocket". */
const plainName = (name: string): string =>
	name
		.slice(name.lastIndexOf("/") + 1)
		.replace(SMX_RE, "")
		.replace(SP_RE, "")
		.toLowerCase();

function nameProblem(name: string): string | null {
	if (name.length > SPONSORED_PLUGIN_NAME_MAX) {
		return `The name of a file is longer than ${SPONSORED_PLUGIN_NAME_MAX} characters`;
	}
	if (HIDDEN_RE.test(name)) {
		return "The name of a file has hidden characters";
	}
	const { problem } = placeUpload(name);
	return problem ? `${name}: ${problem}` : null;
}

function kindOf(name: string): SponsoredPluginFileKind | null {
	if (SOURCE_RE.test(name)) {
		return "source";
	}
	if (placeUpload(name).skipped) {
		return null;
	}
	return SMX_RE.test(name) ? "plugin" : "file";
}

/** Every .smx comes with the .sp of the same name. */
function sourceProblem(files: SponsoredPluginPlan["files"]): string | null {
	const plugins = files.filter(({ kind }) => kind === "plugin");
	if (plugins.length === 0) {
		return "Add the plugin itself, a .smx file";
	}
	const sources = new Set(
		files
			.filter(({ name }) => SP_RE.test(name))
			.map(({ name }) => plainName(name))
	);
	const bare = plugins.find(({ name }) => !sources.has(plainName(name)));
	if (!bare) {
		return null;
	}
	const file = bare.name.slice(bare.name.lastIndexOf("/") + 1);
	const source = file.replace(SMX_RE, ".sp");
	return `Add the source of ${file}: ${source}. Staff read it before they approve`;
}

/**
 * The files of one plugin, checked by name and size before anything is sent.
 * The API runs it again and then looks into every file.
 */
export function planSponsoredPlugin(
	input: readonly { name: string; size: number }[]
): SponsoredPluginPlan {
	const plan: SponsoredPluginPlan = { files: [], leftOut: [], problem: null };
	const names = new Set<string>();
	for (const { name, size } of input) {
		const kind = kindOf(name);
		const problem = nameProblem(name);
		if (problem) {
			return { ...plan, problem };
		}
		if (kind === null) {
			plan.leftOut.push(name);
			continue;
		}
		if (names.has(name.toLowerCase())) {
			return { ...plan, problem: `${name} is in the list twice` };
		}
		if (kind === "source" && size > PLUGIN_UPLOAD_TEXT_MAX_BYTES) {
			return { ...plan, problem: `${name} is bigger than 1 MB` };
		}
		names.add(name.toLowerCase());
		plan.files.push({ kind, name, size });
	}
	const total = plan.files.reduce((sum, { size }) => sum + size, 0);
	if (plan.files.length > PLUGIN_UPLOAD_MAX_FILES) {
		return {
			...plan,
			problem: `Send at most ${PLUGIN_UPLOAD_MAX_FILES} files`,
		};
	}
	if (total > PLUGIN_UPLOAD_MAX_BYTES) {
		return { ...plan, problem: "The files are bigger than 8 MB together" };
	}
	return { ...plan, problem: sourceProblem(plan.files) };
}
