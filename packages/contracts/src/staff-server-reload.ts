/**
 * Staff console: reload a plugin, the phrases or a config on running game
 * servers, without a map change (`/api/servers/admin/plugin-reloads`,
 * titantf/titan#1076). A reload is a few console commands per server, sent
 * through the RCON queue; each server's own answers are the result.
 *
 * No zod here: the web page imports this file.
 */
import {
	CONFIG_PLUGIN_HINT,
	cleanPlugin,
	isConfigPlugin,
} from "./staff-server-configs";
import type { StaffServerPlace } from "./staff-server-place";

export const PLUGIN_RELOADS_PATH = "/api/servers/admin/plugin-reloads";
/** Servers one reload can reach. */
export const RELOAD_SERVERS_MAX = 40;
/** Phrases, a plugin and a config: the most one server gets at once. */
export const RELOAD_COMMANDS_MAX = 3;
export const RELOAD_CFG_MAX = 120;

/** What to reload; "" and false leave that part out. */
export interface ReloadParts {
	/** A file below `cfg/`: `sourcemod/rocket.cfg`. */
	cfg: string;
	phrases: boolean;
	/** Path below `plugins/`, with or without `.smx`. */
	plugin: string;
}

export interface ServerReloadRequest extends ReloadParts {
	/** Restart the plugin also where players are in an MvM run (#4749). */
	duringRun?: boolean;
	serverIds: string[];
}

/** POST: what went to which server. */
export interface ServerReloadSent {
	/** The console lines, in the order they run. */
	commands: string[];
	/** One id per line; none for a server that is offline or `held`: it got nothing. */
	servers: (StaffServerPlace & {
		commandIds: string[];
		/** Players are in an MvM run there, which the restart would end (#4749). */
		held: boolean;
		id: string;
	})[];
}

export interface ReloadCommandStatus {
	/** What the server printed; null until it answered. */
	answer: string | null;
	id: string;
	/** The server picked the command up. */
	taken: boolean;
}

/** GET: how far your own commands are. */
export interface ServerReloadStatus {
	items: ReloadCommandStatus[];
}

const CFG_RE = /^[\w-][\w.-]*(?:\/[\w-][\w.-]*)*\.cfg$/;
const CFG_ROOT_RE = /^\/?cfg\//i;

/** A config as the server wants it: below `cfg/`, forward slashes, with `.cfg`. */
export function cleanCfg(path: string): string {
	const clean = path.trim().replaceAll("\\", "/").replace(CFG_ROOT_RE, "");
	return clean === "" || clean.toLowerCase().endsWith(".cfg")
		? clean
		: `${clean}.cfg`;
}

/** Why a reload cannot be sent, in words for staff; null when it can. */
export function reloadProblem({
	cfg,
	phrases,
	plugin,
}: ReloadParts): string | null {
	const file = cleanCfg(cfg);
	const name = cleanPlugin(plugin);
	if (!(file || phrases || name)) {
		return "Pick a plugin, the phrases or a config to reload";
	}
	if (name && !isConfigPlugin(name)) {
		return `"${name}" is not a plugin name. ${CONFIG_PLUGIN_HINT}`;
	}
	if (
		file &&
		(file.length > RELOAD_CFG_MAX || file.includes("..") || !CFG_RE.test(file))
	) {
		return `"${file}" is not a config. Use the path below the cfg folder, such as sourcemod/rocket.cfg`;
	}
	return null;
}

/**
 * The console lines of a reload. Phrases come first so the plugin starts with
 * the new ones, the config last so its values land in the started plugin.
 */
export function reloadCommands({
	cfg,
	phrases,
	plugin,
}: ReloadParts): string[] {
	const file = cleanCfg(cfg);
	const name = cleanPlugin(plugin);
	return [
		phrases ? "sm_reload_translations" : "",
		name ? `sm plugins reload ${name}` : "",
		file ? `sm_execcfg ${file}` : "",
	].filter(Boolean);
}
