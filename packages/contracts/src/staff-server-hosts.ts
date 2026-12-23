/**
 * Staff console: the machines the game servers run on
 * (`/api/servers/admin/hosts*`, titantf/titan#666).
 *
 * A game server is managed through a panel that speaks the Alchemy API: either
 * Alchemy itself (servers made there) or titan's host agent on our own
 * machines, which answers the same paths with the same JSON. The titan server
 * holds the keys and passes the answers on; the browser never sees a key.
 *
 * Response types plus the rules both sides must agree on: which paths are
 * hidden, which console commands are refused, and who may do what. No zod: the
 * web screens import this file.
 */
import { heldMapInCommand, heldMapMessage } from "./held-maps";
import type { StaffServerPlace } from "./staff-server-place";

export type HostKind = "agent" | "alchemy";

export const HOST_KIND_LABELS: Record<HostKind, string> = {
	agent: "Titan host agent",
	alchemy: "Alchemy",
};

/** What staff can do on a server's machine; each has its own lowest role. */
export type HostFeature =
	| "backupRestore"
	| "backups"
	| "command"
	| "console"
	| "fileWrite"
	| "files"
	| "power"
	| "status";

type StaffRole = "admin" | "mod" | "root";

/**
 * The lowest role per feature. Mods see which servers are connected and how
 * busy they are; the console, power, files and new backups need an admin; a
 * restore replaces the server's files and a delete cannot be undone, so both
 * need root.
 */
export const HOST_FEATURE_ROLES: Record<HostFeature, StaffRole> = {
	backupRestore: "root",
	backups: "admin",
	command: "admin",
	console: "admin",
	fileWrite: "admin",
	files: "admin",
	power: "admin",
	status: "mod",
};

export const POWER_ACTIONS = ["start", "restart", "stop", "kill"] as const;
export type PowerAction = (typeof POWER_ACTIONS)[number];

export const POWER_LABELS: Record<PowerAction, string> = {
	kill: "Force stop",
	restart: "Restart",
	start: "Start",
	stop: "Stop",
};

/** Actions that take the game down: refused while players are on, unless forced. */
export const isStoppingAction = (action: PowerAction): boolean =>
	action !== "start";

export const POWER_REASON_MIN = 5;
export const POWER_REASON_MAX = 200;

export type PowerState =
	| "crashed"
	| "installing"
	| "running"
	| "starting"
	| "stopped"
	| "stopping";

export const POWER_STATE_LABELS: Record<PowerState, string> = {
	crashed: "Crashed",
	installing: "Installing",
	running: "Running",
	starting: "Starting",
	stopped: "Stopped",
	stopping: "Stopping",
};

/** One registry server and the panel that manages its machine, if any. */
export interface ServerHost extends StaffServerPlace {
	/** Registry id of the game server. */
	id: string;
	kind: HostKind | null;
	/** Why it cannot be managed, in words; null when it can. */
	problem: string | null;
	/** False until changes (files, console, power) are switched on for it. */
	writes: boolean;
}

export interface ServerHostList {
	items: ServerHost[];
}

export interface HostStats {
	cpuPercent: number;
	diskTotalBytes: number;
	diskUsedBytes: number;
	memoryBytes: number;
	memoryLimitBytes: number;
	uptimeSeconds: number;
}

export interface HostStatus {
	host: ServerHost;
	/** Players on now, from the panel or the server's last heartbeat. */
	playersOnline: number | null;
	state: PowerState | null;
	stats: HostStats | null;
}

export interface HostConsole {
	lines: string[];
}

export type HostFileType = "directory" | "file" | "symlink";

export interface HostFileEntry {
	/** True when it is text the editor may open. */
	editable: boolean;
	/** ISO time, or null when the panel did not say. */
	modifiedAt: string | null;
	name: string;
	/** From the server's `tf/` folder, with `/`. */
	path: string;
	size: number;
	type: HostFileType;
}

export interface HostFileList {
	entries: HostFileEntry[];
	/** How many entries are not shown because they hold secrets. */
	hidden: number;
	path: string;
}

export interface HostFileContent {
	content: string;
	path: string;
	size: number;
}

export type HostBackupStatus =
	| "creating"
	| "failed"
	| "fetching"
	| "ready"
	| "restoring"
	| "uploading";

export interface HostBackup {
	createdAt: string | null;
	id: string;
	name: string;
	sizeBytes: number;
	status: HostBackupStatus;
}

export interface HostBackupList {
	items: HostBackup[];
}

export const HOST_PATH_MAX = 400;
/**
 * The editor opens text files up to this size, and an upload is at most this
 * big in all: both stay under the API's 256 KiB request limit (apps/server
 * app.ts). Bigger files need their own limit there first.
 */
export const HOST_EDIT_MAX_BYTES = 192 * 1024;
export const HOST_UPLOAD_MAX_BYTES = 240 * 1024;
export const HOST_COMMAND_MAX = 240;
export const HOST_CONSOLE_LINES = 200;
export const HOST_BACKUP_NAME_MAX = 60;

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

/**
 * A path inside the server's `tf/` folder, cleaned: `/` only, no leading or
 * double slash, `""` for the folder itself. Null when it leaves the folder or
 * holds characters no game file has.
 */
export function cleanHostPath(raw: string): string | null {
	const path = raw.trim().replaceAll("\\", "/");
	if (path.length > HOST_PATH_MAX || CONTROL_RE.test(path)) {
		return null;
	}
	const parts = path.split("/").filter((part) => part !== "" && part !== ".");
	if (parts.some((part) => part === ".." || part.endsWith(" "))) {
		return null;
	}
	return parts.join("/");
}

/** The last part of a path. */
export const baseName = (path: string): string =>
	path.slice(path.lastIndexOf("/") + 1);

/** The folder a path is in; `""` for the top. */
export const parentPath = (path: string): string =>
	path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";

/** Files with keys or passwords: titan's `api.cfg`, SourceMod's database list, the server's own config. */
const SECRET_FILES = new Set([
	"api.cfg",
	"databases.cfg",
	"server.cfg",
	"autoexec.cfg",
	"credentials.json",
	"id_rsa",
	"id_ed25519",
]);
const SECRET_NAME_RE =
	/token|secret|passw(?:or)?d|credential|private|\.(?:pem|key|p12|pfx|env)$/i;

/**
 * True for a file or folder the panel never shows, opens or changes: names
 * that hold keys, passwords or tokens, and every dot file or dot folder.
 */
export function isHiddenHostPath(path: string): boolean {
	return path
		.split("/")
		.some(
			(part) =>
				part.startsWith(".") ||
				SECRET_FILES.has(part.toLowerCase()) ||
				SECRET_NAME_RE.test(part)
		);
}

const SECRET_COMMAND_RE =
	/rcon_password|sv_password|sv_setsteamaccount|token|secret|api_?key|passw(?:or)?d/i;
const POWER_COMMAND_RE =
	/^(?:quit|exit|_restart|restart|shutdown|killserver)\b/i;

/** Why a console command is refused, in words; null when it may be sent. */
export function hostCommandProblem(command: string): string | null {
	const text = command.trim();
	if (!text) {
		return "Type a command.";
	}
	if (text.length > HOST_COMMAND_MAX) {
		return `A command has at most ${HOST_COMMAND_MAX} characters.`;
	}
	if (CONTROL_RE.test(text)) {
		return "A command is one line.";
	}
	if (SECRET_COMMAND_RE.test(text)) {
		return "This command reads or sets a secret. Change secrets on the machine itself.";
	}
	if (POWER_COMMAND_RE.test(text)) {
		return "Use the power buttons to stop or restart the server.";
	}
	const held = heldMapInCommand(text);
	return held ? heldMapMessage(held) : null;
}

/** "1.2 MB" for a size in bytes. */
export function formatBytes(bytes: number): string {
	if (bytes < 1024) {
		return `${bytes} B`;
	}
	const units = ["KB", "MB", "GB", "TB"];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}
