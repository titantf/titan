/**
 * Staff console: game modes and the plugins and settings of all servers and of
 * one server (`/api/servers/admin/configs*`, titantf/titan#1746). A game mode is
 * a config of kind `pack`: the name it had when it was a mode pack.
 *
 * Five levels decide which plugins run and what each setting is, the later one
 * wins: all servers, the server's template, the game mode of the map, the
 * server, the single map (kept inside its game mode). `resolveConfig` is the one
 * place that works out the result.
 *
 * Response types plus the rules both sides must agree on: which plugin and
 * setting names are accepted, and what a whole config may hold. No zod here: the
 * web editor imports this file. Reading a `.cfg` file: staff-server-config-text.ts.
 */
import { isPoolMap } from "./staff-map-pools";
import type { StaffServerPlace } from "./staff-server-place";

export const CONFIG_NAME_MAX = 60;
export const CONFIG_DESCRIPTION_MAX = 300;
/** Plugins in one list (the hub's "unload everything" list has about 150). */
export const CONFIG_PLUGINS_MAX = 250;
export const CONFIG_SETTINGS_MAX = 300;
/** Maps of one game mode with their own plugins or settings. */
export const CONFIG_MAPS_MAX = 100;
/** Map names or `prefix_*` entries that say which maps a game mode is for. */
export const CONFIG_MATCHES_MAX = 60;
export const CONFIG_VALUE_MAX = 200;
/** Saved versions kept per config, the newest ones. */
export const CONFIG_VERSIONS_KEPT = 50;

export type ConfigKind = "all" | "pack" | "server";

/** Key of the config every server starts from. */
export const ALL_SERVERS_KEY = "all";
export const packKey = (id: string): string => `pack-${id}`;
export const serverKey = (id: string): string => `server-${id}`;

/** `all`, `pack-<id>` or `server-<id>`. */
const CONFIG_KEY_RE = /^(?:all|(pack|server)-([0-9a-f]{24}))$/;

export function parseConfigKey(
	key: string
): { id: string | null; kind: ConfigKind } | null {
	const match = CONFIG_KEY_RE.exec(key);
	if (!match) {
		return null;
	}
	return match[1]
		? { id: match[2] ?? null, kind: match[1] as ConfigKind }
		: { id: null, kind: "all" };
}

export interface ConfigPlugin {
	/** Path below `plugins/` without `.smx`: `disabled/prophunt/prophunt`. */
	name: string;
	/** Off: switched off here although an earlier level switches it on. */
	on: boolean;
}

export interface ConfigSetting {
	/** A server setting (cvar): `mp_timelimit`. */
	name: string;
	value: string;
}

/** What every level can hold. */
export interface ConfigPart {
	plugins: ConfigPlugin[];
	settings: ConfigSetting[];
}

/** The last level, inside a game mode: one map, or every map with one start. */
export interface ConfigMap extends ConfigPart {
	/** `vsh_moon`, or `vsh_moon_*`: only the entry that fits a map best counts. */
	map: string;
}

/** What staff edit. `matches` and `maps` are empty on anything but a game mode. */
export interface ConfigContent extends ConfigPart {
	description: string;
	maps: ConfigMap[];
	/** `vsh_*` for every map that starts with it, or one whole map name. */
	matches: string[];
	name: string;
}

/** One row of GET /configs. */
export interface ServerConfigSummary {
	description: string;
	key: string;
	kind: ConfigKind;
	mapCount: number;
	matches: string[];
	name: string;
	pluginCount: number;
	/** Goes up by one with every save; 0 when nothing was saved yet. */
	revision: number;
	settingCount: number;
	updatedAt: string | null;
}

export interface ServerConfig extends ServerConfigSummary {
	maps: ConfigMap[];
	plugins: ConfigPlugin[];
	settings: ConfigSetting[];
}

/** A server of the registry. */
export interface ConfigServer extends StaffServerPlace {
	enabled: boolean;
	id: string;
}

export interface ServerConfigList {
	/** All servers first, then the game modes A to Z, then each server. */
	items: ServerConfigSummary[];
	servers: ConfigServer[];
}

/** One saved version, newest first. */
export interface ServerConfigVersion {
	change: string;
	createdAt: string | null;
	revision: number;
}

export interface ServerConfigVersionList {
	items: ServerConfigVersion[];
}

/** A level, in the order they are applied. */
export const CONFIG_LEVELS = [
	"all",
	"template",
	"pack",
	"server",
	"map",
] as const;
export type ConfigLevel = (typeof CONFIG_LEVELS)[number];

export const CONFIG_LEVEL_LABELS: Record<ConfigLevel, string> = {
	all: "All servers",
	map: "This map",
	pack: "Game mode",
	server: "This server",
	template: "Template",
};

/** One plugin ("on" or "off") or setting of the result. */
export interface ResolvedValue {
	/** The level the value comes from. */
	from: ConfigLevel;
	name: string;
	/** Values of earlier levels it replaced, in order. */
	replaced: { from: ConfigLevel; value: string }[];
	value: string;
}

/** GET /configs/result: what a server would run on a map. */
export interface ResolvedConfig {
	/** The game mode that is for this map; null when none is. */
	pack: { key: string; name: string } | null;
	plugins: ResolvedValue[];
	settings: ResolvedValue[];
	/** The server's template; its game modes are the ones the maps use. */
	template: { id: string; name: string } | null;
}

/* ---------------------------------- names --------------------------------- */

const PLUGIN_RE =
	/^[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9_.-]*){0,4}$/;
const SMX_RE = /\.smx$/i;
const SETTING_RE = /^[A-Za-z_][A-Za-z0-9_.]{0,63}$/;
/** Control characters, quotes and `;` would end the value and start a command. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is refused
const BAD_VALUE_RE = /[\u0000-\u001f\u007f";]/;
const SECRET_RE =
	/pass(?:word|wd)?(?:_|$)|secret|token|steamaccount|webhook|api_?key|(?:^|_)key$/i;

/** Console commands, not settings: they act on the server when they are run. */
const COMMANDS = new Set([
	"_restart",
	"addip",
	"alias",
	"banid",
	"bind",
	"changelevel",
	"changelevel2",
	"con_logfile",
	"exec",
	"exit",
	"hostport",
	"ip",
	"kick",
	"kickid",
	"killserver",
	"log_dest",
	"logaddress_add",
	"map",
	"meta",
	"plugin_load",
	"plugin_unload",
	"quit",
	"rcon",
	"rcon_address",
	"restart",
	"servercfgfile",
	"sm",
	"sm_cvar",
	"sm_execcfg",
	"sm_rcon",
	"sm_tf2x10_setmod",
	"stuffcmds",
	"sv_rcon_whitelist_address",
	"writeid",
	"writeip",
]);

/** What the game servers never take from here (titan-server/template.sp). */
const REFUSED_RE = /^(?:sv_cheats$|rcon|sv_rcon)/i;

/** A plugin name as it is stored: no `.smx`, forward slashes. */
export const cleanPlugin = (name: string): string =>
	name.trim().replaceAll("\\", "/").replace(SMX_RE, "");

export const isConfigPlugin = (name: string): boolean =>
	name.length <= 120 && PLUGIN_RE.test(name) && !name.includes("..");

export const CONFIG_PLUGIN_HINT =
	"Use the path below the plugins folder, such as disabled/prophunt/prophunt";

/** Its value must not be readable by staff, so it stays in the server's own file. */
export const isSecretSetting = (name: string): boolean => SECRET_RE.test(name);

/** Why a setting name is refused, in words for staff; null when it is fine. */
export function settingNameProblem(name: string): string | null {
	if (!SETTING_RE.test(name)) {
		return `"${name}" is not a setting name`;
	}
	if (COMMANDS.has(name.toLowerCase())) {
		return `${name} is a command, not a setting`;
	}
	if (isSecretSetting(name)) {
		return `${name} holds a secret. Keep it in the server's own file`;
	}
	if (REFUSED_RE.test(name)) {
		return `${name} cannot be set here. The game servers refuse it`;
	}
	return null;
}

export function settingValueProblem(value: string): string | null {
	if (value.length > CONFIG_VALUE_MAX) {
		return `A value has at most ${CONFIG_VALUE_MAX} characters`;
	}
	return BAD_VALUE_RE.test(value)
		? 'A value cannot have quotes ("), semicolons or line breaks'
		: null;
}

/** `vsh_*`, one whole map name, or `*` for every map. */
export function isMapMatch(match: string): boolean {
	const stem = match.endsWith("*") ? match.slice(0, -1) : match;
	return match === "*" || isPoolMap(stem);
}

export const MAP_MATCH_HINT =
	"A map name, or the start of one with a star: vsh_*";

/* ---------------------------------- levels -------------------------------- */

const keyOf = (name: string) => name.toLowerCase();

/** How well an entry fits a map; -1 when it does not. */
function matchScore(match: string, map: string): number {
	const wanted = keyOf(match);
	if (!wanted.endsWith("*")) {
		return wanted === keyOf(map) ? Number.POSITIVE_INFINITY : -1;
	}
	const stem = wanted.slice(0, -1);
	return keyOf(map).startsWith(stem) ? stem.length : -1;
}

/**
 * The game mode a map belongs to: its whole name beats a prefix, a longer prefix
 * beats a shorter one. Two modes of one template never share an entry
 * (`packsClash`), so the answer does not depend on their order.
 */
export function packForMap<T extends { matches: readonly string[] }>(
	packs: readonly T[],
	map: string
): T | null {
	let best: T | null = null;
	let bestScore = -1;
	for (const pack of packs) {
		for (const match of pack.matches) {
			const score = matchScore(match, map);
			if (score > bestScore) {
				best = pack;
				bestScore = score;
			}
		}
	}
	return best;
}

/** The first entry two game modes share, or null. */
export function packsClash(
	a: { matches: readonly string[] },
	b: { matches: readonly string[] }
): string | null {
	const taken = new Set(a.matches.map(keyOf));
	return b.matches.find((match) => taken.has(keyOf(match))) ?? null;
}

/**
 * The entry of a game mode for one map, chosen as the game mode itself is: the
 * whole name beats a start with a star, a longer start beats a shorter one.
 */
export function entryForMap(
	maps: readonly ConfigMap[],
	map: string
): ConfigMap | null {
	let best: ConfigMap | null = null;
	let bestScore = -1;
	for (const entry of maps) {
		const score = matchScore(entry.map, map);
		if (score > bestScore) {
			best = entry;
			bestScore = score;
		}
	}
	return best;
}

type Layer = readonly [ConfigLevel, readonly { name: string; value: string }[]];

function merge(layers: readonly Layer[]): ResolvedValue[] {
	const out = new Map<string, ResolvedValue>();
	for (const [from, entries] of layers) {
		for (const { name, value } of entries) {
			const before = out.get(keyOf(name));
			out.set(keyOf(name), {
				from,
				name,
				replaced: before
					? [...before.replaced, { from: before.from, value: before.value }]
					: [],
				value,
			});
		}
	}
	return [...out.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

/** What a server runs on `map`, and the level each value comes from. */
export function resolveConfig({
	all,
	map,
	packs,
	server,
	template = null,
}: {
	all: ConfigPart | null;
	map: string;
	/** The game modes of the server's template. */
	packs: readonly (ConfigContent & { key: string })[];
	server: ConfigPart | null;
	/** The server's template; null or left out when it has none. */
	template?: (ConfigPart & { id: string; name: string }) | null;
}): ResolvedConfig {
	const pack = packForMap(packs, map);
	const one = pack ? entryForMap(pack.maps, map) : null;
	const parts: [ConfigLevel, ConfigPart | null | undefined][] = [
		["all", all],
		["template", template],
		["pack", pack],
		["server", server],
		["map", one],
	];
	return {
		pack: pack ? { key: pack.key, name: pack.name } : null,
		plugins: merge(
			parts.map(([from, part]) => [
				from,
				(part?.plugins ?? []).map(({ name, on }) => ({
					name,
					value: on ? "on" : "off",
				})),
			])
		),
		settings: merge(parts.map(([from, part]) => [from, part?.settings ?? []])),
		template: template ? { id: template.id, name: template.name } : null,
	};
}

/* --------------------------------- checks --------------------------------- */

function twice(names: readonly string[]): string | null {
	const seen = new Set<string>();
	for (const name of names) {
		if (seen.has(keyOf(name))) {
			return name;
		}
		seen.add(keyOf(name));
	}
	return null;
}

function partProblem({ plugins, settings }: ConfigPart): string | null {
	if (plugins.length > CONFIG_PLUGINS_MAX) {
		return `A list holds ${CONFIG_PLUGINS_MAX} plugins at most`;
	}
	if (settings.length > CONFIG_SETTINGS_MAX) {
		return `A list holds ${CONFIG_SETTINGS_MAX} settings at most`;
	}
	const badPlugin = plugins.find(({ name }) => !isConfigPlugin(name));
	if (badPlugin) {
		return `"${badPlugin.name}" is not a plugin name. ${CONFIG_PLUGIN_HINT}`;
	}
	for (const { name, value } of settings) {
		const problem = settingNameProblem(name) ?? settingValueProblem(value);
		if (problem) {
			return problem.includes(name) ? problem : `${name}: ${problem}`;
		}
	}
	const repeated =
		twice(plugins.map((plugin) => plugin.name)) ??
		twice(settings.map((setting) => setting.name));
	return repeated ? `${repeated} is in the list twice` : null;
}

/** Why a config cannot be saved, in words for staff; null when it can. */
export function configProblem(
	content: Omit<ConfigContent, "description" | "name">,
	kind: ConfigKind
): string | null {
	const { maps, matches } = content;
	if (kind !== "pack" && maps.length + matches.length > 0) {
		return "Only a game mode has maps";
	}
	if (matches.length > CONFIG_MATCHES_MAX) {
		return `A game mode names ${CONFIG_MATCHES_MAX} maps or prefixes at most`;
	}
	if (maps.length > CONFIG_MAPS_MAX) {
		return `A game mode holds ${CONFIG_MAPS_MAX} maps with their own settings at most`;
	}
	const badMatch = matches.find((match) => !isMapMatch(match));
	if (badMatch !== undefined) {
		return `"${badMatch}" is not a map. ${MAP_MATCH_HINT}`;
	}
	const badMap = maps.find(({ map }) => map === "*" || !isMapMatch(map));
	if (badMap) {
		return `"${badMap.map}" is not a map. ${MAP_MATCH_HINT}`;
	}
	const repeated = twice(matches) ?? twice(maps.map((entry) => entry.map));
	if (repeated) {
		return `${repeated} is in the game mode twice`;
	}
	const stray = maps.find((entry) => !packForMap([content], entry.map));
	if (stray) {
		return `${stray.map} is not one of this game mode's maps`;
	}
	for (const entry of maps) {
		const problem = partProblem(entry);
		if (problem) {
			return `${entry.map}: ${problem}`;
		}
	}
	return partProblem(content);
}
