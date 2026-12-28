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
import { isStopRcon } from "./staff-rcon";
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

/** Actions that take the game down: they need `mayHavePlayers` to be false, or a reason. */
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

/** States in which no game runs, so nobody can be on the server. */
const NO_GAME_STATES = new Set<PowerState>([
	"crashed",
	"installing",
	"stopped",
]);

/**
 * True while somebody plays, or while nobody can say so: an unknown count is
 * not an empty server. Everything that takes the game down asks for a reason
 * then (stop, restart, force stop, a backup put back).
 */
export function mayHavePlayers(
	players: number | null,
	state: PowerState | null
): boolean {
	if (players === null) {
		return !(state && NO_GAME_STATES.has(state));
	}
	return players > 0;
}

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
	/** Stands for this exact text: sent back on save, so a newer one is not overwritten. */
	version: string;
}

/** The answer to a change that a machine may take a while to finish. */
export interface HostChange {
	ok: true;
	/** True when the machine is still working on it; the page reads it again. */
	pending: boolean;
}

export interface HostFileSaved {
	ok: true;
	version: string;
}

export interface HostUploaded extends HostChange {
	uploaded: string[];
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
 * The editor opens text files up to this size: a save stays under the API's
 * 256 KiB request limit (apps/server app.ts).
 */
export const HOST_EDIT_MAX_BYTES = 192 * 1024;
/** The files of one upload together. */
export const HOST_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
/** The request limit of the upload route: its files and the form around them. */
export const HOST_UPLOAD_BODY_BYTES = HOST_UPLOAD_MAX_BYTES + 512 * 1024;
/** Exactly the upload route of one server. */
export const HOST_UPLOAD_PATH_RE =
	/^\/api\/servers\/admin\/hosts\/[a-f0-9]{24}\/files\/upload$/i;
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

/**
 * Config files with keys or passwords: titan's `api.cfg`, SourceMod's database
 * list, the server's own configs and the ones with Discord webhooks. A copy
 * next to it (`server_old.cfg`, `server.cfg.bak`, `api (copy).cfg`) holds the
 * same secrets, so the name may go on after anything but a letter or digit.
 */
const SECRET_CONFIG_RE =
	/^(?:api|autoexec|databases|discord|remotetargets|server|tf2server)(?:[^a-z0-9].*)?\.(?:cfg|bak|old|orig|save|backup|tmp)(?:[^a-z0-9].*)?$/;
/** The empty example titan ships holds no key. */
const EXAMPLE_RE = /^[a-z0-9_-]+\.example\.cfg$/;
/** Settings of one machine (`rtd.local.cfg`), as titan keeps its own keys. */
const LOCAL_CONFIG_RE = /\.local\.cfg(?:[^a-z0-9].*)?$/;
const KEY_FILE_RE = /^id_(?:rsa|dsa|ecdsa|ed25519)(?:[^a-z0-9].*)?$/;
const SECRET_NAME_RE =
	/token|secret|passw(?:or)?d|credential|private|webhook|authkey|api_?key|\.(?:pem|key|p12|pfx|env)$/;
/** Windows opens `API~1.CFG` as another file: the long name cannot be checked. */
const SHORT_NAME_RE = /~\d+(?:\.|$)/;

/** True for the name of one file or folder that holds keys, passwords or tokens. */
function isSecretName(raw: string): boolean {
	const name = raw.normalize("NFKC").toLowerCase();
	return (
		(SECRET_CONFIG_RE.test(name) && !EXAMPLE_RE.test(name)) ||
		LOCAL_CONFIG_RE.test(name) ||
		KEY_FILE_RE.test(name) ||
		SECRET_NAME_RE.test(name) ||
		SHORT_NAME_RE.test(name)
	);
}

/** True when a part of the path is a name that holds secrets (dot files left aside). */
export const isSecretHostPath = (path: string): boolean =>
	path.split("/").some(isSecretName);

/**
 * True for a file or folder the panel never shows, opens or changes: names
 * that hold keys, passwords or tokens, and every dot file or dot folder.
 */
export function isHiddenHostPath(path: string): boolean {
	return path
		.split("/")
		.some((part) => part.startsWith(".") || isSecretName(part));
}

/** Longer lines are data, not settings. */
const SETTING_LINE_MAX = 2000;
const LINE_END_RE = /[\r\n;]+/;
/** `key value`, `key = value` and `"key" "value"`, also after `sm_cvar`. */
const SETTING_RE =
	/^[\s"{]{0,40}(?:(?:sm_cvar|set|setinfo)\s{1,20})?([\w.-]{1,80})(?![\w.-])"?\s{0,40}[=:]?\s{0,40}"?([^\s"]{1,400})"?\s{0,20}(.{0,3})/i;
const PASSWORD_CVARS = new Set([
	"rcon_password",
	"sv_password",
	"sv_setsteamaccount",
	"tv_password",
	"tv_relaypassword",
]);
const SECRET_KEY_RE = /token|secret|passw(?:or)?d|api_?key|webhook/i;
const SECRET_VALUE_MIN = 8;
const NOTHING_MORE_RE = /^[\s,}\]]*(?:\/\/|$)/;
const WEBHOOK_RE = /discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\//i;
const KEY_BLOCK_RE = /-----BEGIN [A-Z ]{0,40}PRIVATE KEY/;

function isSecretSetting(line: string): boolean {
	if (line.length > SETTING_LINE_MAX) {
		return false;
	}
	const [, key = "", value = "", rest = ""] = SETTING_RE.exec(line) ?? [];
	if (!key || value.startsWith("//") || value.startsWith("#")) {
		return false;
	}
	if (PASSWORD_CVARS.has(key.toLowerCase())) {
		return true;
	}
	// More words after the value make it a sentence, not a key.
	return (
		SECRET_KEY_RE.test(key) &&
		value.length >= SECRET_VALUE_MIN &&
		NOTHING_MORE_RE.test(rest)
	);
}

/**
 * True when a text file holds a password, token or key under a name that does
 * not say so (`rcon_password` in a mode config). It finds the usual settings of
 * game servers, not every secret there can be: the names above come first.
 */
export function hasSecretText(text: string): boolean {
	return (
		KEY_BLOCK_RE.test(text) ||
		WEBHOOK_RE.test(text) ||
		text.split(LINE_END_RE).some(isSecretSetting)
	);
}

const SECRET_COMMAND_RE =
	/rcon_password|sv_password|sv_setsteamaccount|token|secret|api_?key|passw(?:or)?d/i;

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
	// The same check as the live console (./staff-rcon): also a command later in
	// the line, in quotes, or behind another command.
	if (isStopRcon(text)) {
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
