// Old Hub map-cfg loader (game/server/plugins/titan-mapconfigs.sp), replayed
// over the configs in game/custom/hub/map-cfg: on each map unload_gamemodes.cfg
// runs, then every <prefix>.cfg whose name starts the map, in path order. The
// server keeps loaded plugins and cvar values across map changes, so these
// tests carry both from map to map and check that nothing one mode sets leaks
// into the next (issue #40: x1000 left on under Freak Fortress and Dodgeball).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export const ROOT = join(import.meta.dir, "..", "..");
const MAP_CFG = join(ROOT, "game", "custom", "hub", "map-cfg");
export const MAP_CYCLE = join(
	ROOT,
	"game",
	"custom",
	"hub",
	"umc_mapcycle.txt"
);
/** What a server of one mode has in map-cfg/zz-server (titantf/titan#7080). */
const OWN = join(ROOT, "game", "custom", "hub", "own");
const EXEC_PREFIX = "sourcemod/map-cfg/";
const TOKEN_RE = /"(?<quoted>[^"]*)"|(?<bare>\S+)/gu;
export const CYCLE_RE =
	/^\s*"(?<map>[^"]+)"\s*\{\s*(?:"display"\s*"(?<display>[^"]+)"\s*)?\}/u;
export const LINE_RE = /\r?\n/u;
// Plugin cvars: only the plugin reads them, and the mode that loads the plugin
// sets them. hostname: every mode config sets it and titan-server formats it.
const NOT_ENGINE = [
	"cv_bumpercar_",
	"hale_",
	"jm_",
	"mgemod_",
	"mtf2_",
	"pb_",
	"portalgun_",
	"sb_",
	"sbox_",
	"sf2_",
	"sm_",
	"tf2x10", // tf2x10_, tf2x100_, tf2x1000_
];
export const isEngineCvar = (name: string) =>
	name !== "hostname" && !NOT_ENGINE.some((p) => name.startsWith(p));

export const X1000 = "ctf_2fort";
export const FF2 = "vsh_manncohq_v14";
export const DODGEBALL = "tfdb_box_night_a3";
export const X1000_PLUGIN = "disabled/tf2x1000";
export const FF2_PLUGIN = "disabled/freakfortress/freak_fortress_2";
export const DB_PLUGIN = "disabled/dodgeball/tf2_dodgeball";
export const SF2_PLUGIN = "disabled/slender/sf2";

export interface Server {
	cvars: Map<string, string>;
	plugins: Set<string>;
}

const texts = new Map<string, string[]>();
export function lines(rel: string): string[] {
	let cached = texts.get(rel);
	if (!cached) {
		cached = readFileSync(join(MAP_CFG, rel), "utf8").split(LINE_RE);
		texts.set(rel, cached);
	}
	return cached;
}

export function tokens(line: string): string[] {
	const out: string[] = [];
	for (const m of line.matchAll(TOKEN_RE)) {
		const { quoted, bare } = m.groups ?? {};
		const word = quoted ?? bare ?? "";
		if (bare?.startsWith("//")) {
			break;
		}
		out.push(word);
	}
	return out;
}

/** Runs one config file the way the engine does, with SourceMod's commands. */
export function exec(server: Server, rel: string, depth = 0): void {
	if (depth > 8) {
		throw new Error(`exec loop at ${rel}`);
	}
	run(server, lines(rel), depth);
}

function run(server: Server, config: string[], depth = 0): void {
	for (const line of config) {
		const t = tokens(line.trim());
		const [cmd, a, b, c] = t;
		if (!cmd || cmd.startsWith("#")) {
			continue;
		}
		if (cmd === "exec") {
			// server.cfg and other files outside the tree set none of these cvars
			if (a?.startsWith(EXEC_PREFIX)) {
				exec(server, a.slice(EXEC_PREFIX.length), depth + 1);
			}
		} else if (cmd === "sm" && a === "plugins" && c) {
			if (b === "load") {
				server.plugins.add(c);
			} else if (b === "unload") {
				server.plugins.delete(c);
			}
		} else if (cmd === "sm_cvar" && a !== undefined && b !== undefined) {
			server.cvars.set(a, b);
		} else if (a !== undefined) {
			server.cvars.set(cmd, a);
		}
	}
}

function walk(dir: string): string[] {
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) {
			out.push(...walk(full));
		} else if (name.toLowerCase().endsWith(".cfg")) {
			out.push(relative(MAP_CFG, full).replaceAll("\\", "/"));
		}
	}
	return out;
}
export const ALL = walk(MAP_CFG);

const RESET = `exec ${EXEC_PREFIX}unload_gamemodes.cfg`;
const fileName = (rel: string) => rel.slice(rel.lastIndexOf("/") + 1, -4);
const folder = (rel: string) => rel.slice(0, rel.lastIndexOf("/"));

/** A config whose first command unloads every mode. */
function resetsModes(rel: string): boolean {
	const first = readFileSync(join(MAP_CFG, rel), "utf8")
		.split(LINE_RE)
		.map((line) => line.trim())
		.find((line) => line && !line.startsWith("//"));
	return first?.toLowerCase() === RESET;
}

/**
 * The configs titan-mapconfigs runs for a map, in its order. A match is left
 * out when a longer one from another folder resets the modes first (#708).
 */
export function configsFor(map: string): string[] {
	const lower = map.toLowerCase();
	const found = ALL.filter((rel) => {
		const name = fileName(rel);
		return !name.includes("load_") && lower.startsWith(name.toLowerCase());
	}).sort((x, y) => (x < y ? -1 : Number(x > y)));
	return found.filter(
		(rel) =>
			!found.some(
				(other) =>
					fileName(other).length > fileName(rel).length &&
					folder(other).toLowerCase() !== folder(rel).toLowerCase() &&
					resetsModes(other)
			)
	);
}

function changeLevel(server: Server, map: string): Server {
	exec(server, "unload_gamemodes.cfg");
	for (const rel of configsFor(map)) {
		exec(server, rel);
	}
	return server;
}

export function play(...maps: string[]): Server {
	const server: Server = { cvars: new Map(), plugins: new Set() };
	for (const map of maps) {
		changeLevel(server, map);
	}
	return server;
}

/** A file of a server of one mode: its every_map.cfg or mode.txt. */
export const ownLines = (own: string, file: string): string[] =>
	readFileSync(join(OWN, own, file), "utf8").split(LINE_RE);

/** The same on a server of one mode: mode.txt stands in for the map's name. */
export function playOwn(own: string, ...maps: string[]): Server {
	const server: Server = { cvars: new Map(), plugins: new Set() };
	const mode = ownLines(own, "mode.txt")[0]?.trim();
	for (const map of maps) {
		changeLevel(server, mode || map);
		run(server, ownLines(own, "every_map.cfg"));
	}
	return server;
}

export function engineCvars(server: Server): Record<string, string> {
	return Object.fromEntries(
		[...server.cvars].filter(([name]) => isEngineCvar(name)).sort()
	);
}

export function cycleMaps(): string[] {
	const maps = new Set<string>();
	for (const line of readFileSync(MAP_CYCLE, "utf8").split(LINE_RE)) {
		const m = CYCLE_RE.exec(line);
		if (m?.groups?.map) {
			maps.add(m.groups.display ?? m.groups.map);
		}
	}
	return [...maps];
}

/** The maps of one group of the map rotation. */
export function groupMaps(group: string): string[] {
	const cycle = readFileSync(MAP_CYCLE, "utf8");
	const body = cycle.split(`\n    "${group}"`)[1]?.split("\n    }")[0] ?? "";
	return body.split(LINE_RE).flatMap((line) => {
		const { map, display } = CYCLE_RE.exec(line)?.groups ?? {};
		return map ? [display ?? map] : [];
	});
}
