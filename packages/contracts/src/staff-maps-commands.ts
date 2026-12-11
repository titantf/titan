/**
 * Staff console: maps manager and commands manager
 * (`/api/servers/admin/maps*`, `/map-requests*`, `/commands*`).
 *
 * Response types plus the small parsing rules both sides must agree on (what
 * a map name is, how a pasted command line is read). No zod here: the web
 * dialogs import this file to preview a paste before it is sent.
 */
import type { PageResult } from "./pagination";

/* --------------------------------- maps ---------------------------------- */

/** A map name as the game uses it: letters, digits, `_`, `.`, `-`; 1 to 128 long. */
export const MAP_NAME_RE = /^[\w.-]{1,128}$/u;

/** Longest note staff can leave on a map request (`MapRequest.reviewNote`). */
export const MAP_REQUEST_NOTE_MAX = 1000;
/** Shortest note that counts when a request is rejected. */
export const MAP_REQUEST_NOTE_MIN = 3;

export type MapRequestStatus = "open" | "accepted" | "rejected" | "done";
export type MapRequestType = "Map Addition" | "Map Update" | "Map Removal";

/** One row of GET /api/servers/admin/map-requests. */
export interface StaffMapRequest {
	createdAt: string | null;
	id: string;
	/** Source link the player gave; empty when none. */
	link: string;
	mapName: string;
	reason: string;
	/** The player who asked; null when the account is gone. `id` is the user id. */
	requester: { avatar: string; id: string; name: string } | null;
	reviewedAt: string | null;
	/** Staff member who last decided; null while the request is open. */
	reviewer: { name: string } | null;
	/** Note to the player (they see it on their own requests). */
	reviewNote: string;
	status: MapRequestStatus;
	steamId: string;
	type: MapRequestType;
}

/** Order of GET /api/servers/admin/map-requests, by the time the request was sent. */
export type MapRequestSort = "newest" | "oldest";

/** Requests per status under the current search and type (`all` = their sum). */
export type StaffMapRequestCounts = Record<MapRequestStatus | "all", number>;

export interface StaffMapRequestList extends PageResult<StaffMapRequest> {
	counts: StaffMapRequestCounts;
}

/** A map of the library as staff routes answer it. */
export interface StaffMap {
	addedAt: string | null;
	id: string;
	map: string;
	/** https URL, or empty. */
	thumbnailUrl: string;
}

/** POST /maps/bulk and POST /commands/bulk. */
export interface StaffBulkAddResult {
	inserted: number;
	/** Left out because the name is already there (or repeated in the paste). */
	skipped: number;
}

const NEWLINE_RE = /\r?\n/u;

/** A textarea as trimmed, non-empty lines. */
export const pastedLines = (text: string): string[] =>
	text
		.split(NEWLINE_RE)
		.map((line) => line.trim())
		.filter(Boolean);

export interface ParsedMapNames {
	/** Lines that are not a map name, as typed. */
	invalid: string[];
	/** Valid names, each once (the first spelling wins; case is ignored). */
	names: string[];
	/** Valid lines dropped because the same name came earlier in the paste. */
	repeated: number;
}

/** Reads "one map name per line". Used by the dialog preview and the route. */
export function parseMapNames(text: string): ParsedMapNames {
	const seen = new Set<string>();
	const out: ParsedMapNames = { invalid: [], names: [], repeated: 0 };
	for (const line of pastedLines(text)) {
		if (!MAP_NAME_RE.test(line)) {
			out.invalid.push(line);
			continue;
		}
		const key = line.toLowerCase();
		if (seen.has(key)) {
			out.repeated += 1;
			continue;
		}
		seen.add(key);
		out.names.push(line);
	}
	return out;
}

/** "MVM" of `mvm_coaltown`, "CP" of `cp_dustbowl`; "MAP" when there is no prefix. */
export function mapPrefix(map: string): string {
	const [head = "", ...rest] = map.split("_");
	return rest.length > 0 && head.length > 0 && head.length <= 6
		? head.toUpperCase()
		: "MAP";
}

/* ------------------------------- commands -------------------------------- */

export const COMMAND_LIMITS = {
	alias: 256,
	category: 64,
	command: 128,
	description: 2000,
} as const;

/** Category of a command that names none. */
export const DEFAULT_COMMAND_CATEGORY = "Miscellaneous";

/** A chat command as staff routes answer it. */
export interface StaffCommand {
	alias: string;
	category: string;
	command: string;
	description: string;
	id: string;
}

/** What staff type for one command. */
export interface CommandDraft {
	alias: string;
	category: string;
	command: string;
	description: string;
}

/** One `command|alias|description|category` line (legacy addcommands format). */
export function splitCommandLine(line: string): CommandDraft {
	const [command = "", alias = "", description = "", category = ""] =
		line.split("|");
	return {
		alias: alias.trim(),
		category: category.trim() || DEFAULT_COMMAND_CATEGORY,
		command: command.trim(),
		description: description.trim(),
	};
}

/** Why a draft cannot be saved, or null when it can. */
export function commandDraftProblem(draft: CommandDraft): string | null {
	if (!draft.command) {
		return "No command name";
	}
	for (const field of [
		"command",
		"alias",
		"description",
		"category",
	] as const) {
		if (draft[field].length > COMMAND_LIMITS[field]) {
			return `The ${field} is longer than ${COMMAND_LIMITS[field]} characters`;
		}
	}
	return null;
}

export interface ParsedCommandLines {
	/** Readable lines dropped because the same command came earlier in the paste. */
	repeated: number;
	/** Readable commands, each name once (case is ignored). */
	rows: CommandDraft[];
	/** The pasted lines behind `rows`, in the same order (what is sent). */
	source: string[];
	/** Lines that cannot be read: 1-based line number among the non-empty lines. */
	unreadable: { line: number; problem: string; text: string }[];
}

/** Reads a paste of command lines for the preview table. */
export function parseCommandLines(text: string): ParsedCommandLines {
	const seen = new Set<string>();
	const out: ParsedCommandLines = {
		repeated: 0,
		rows: [],
		source: [],
		unreadable: [],
	};
	for (const [index, line] of pastedLines(text).entries()) {
		const draft = splitCommandLine(line);
		const problem = commandDraftProblem(draft);
		if (problem) {
			out.unreadable.push({ line: index + 1, problem, text: line });
			continue;
		}
		const key = draft.command.toLowerCase();
		if (seen.has(key)) {
			out.repeated += 1;
			continue;
		}
		seen.add(key);
		out.rows.push(draft);
		out.source.push(line);
	}
	return out;
}
