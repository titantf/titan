/**
 * Commands of the plugins that run beside the titan ones, for collisions.ts:
 *
 *   - the Hub plugins game/server/setup.sh compiles from game/server/plugins
 *     (its `own` lists and Ultimate Mapchooser), read from their source;
 *   - what the live server has beyond that (stock SourceMod, the Hub archive):
 *     the snapshot in docs/game/live-commands (third-party.md and
 *     server-plugins.md), only the names a titan plugin has too.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { lineOf, SP_EXT_RE, stripComments } from "./docs-gen-source";
import { ROOT } from "./plugin-deps";
import type { Reg } from "./smx-regs";

const HUB_PLUGINS = "game/server/plugins";
const LIVE_SNAPSHOTS = [
	"docs/game/live-commands/third-party.md",
	"docs/game/live-commands/server-plugins.md",
	"docs/game/live-commands/fight-plugins.md",
];

const OWN_RE = /\bown\+?=\((?<names>[^)]*)\)/gu;
const HUB_LOOP_RE =
	/^for p in (?<names>[^;$]+); do if \[\[ " \$TITAN_HUB_PLUGINS "/mu;
const PLUGIN_NAME_RE = /^[\w-]+$/u;
const SPACES_RE = /\s+/u;

const REG_RE =
	/\b(?<fn>RegConsoleCmd|RegAdminCmd|RegServerCmd)\s*\(\s*"(?<name>[^"]+)"\s*,\s*(?<callback>\w+)/gu;
/** sm_dev_cmds: its other registrations are for Left 4 Dead and CS:S. */
const DEV_REG_RE =
	/\b(?<fn>DevCmd)\s*\(\s*"(?<name>[^"]+)"\s*,\s*(?<callback>\w+)/gu;
const FREE_GUARD_RE = /if \(!CommandExists\("(?<name>[^"]+)"\)\)\s*\{?\s*$/u;

/** A `## Plugin` heading or the command cell of a row (most have no description). */
const LIVE_LINE_RE = /^(?:## (?<plugin>.+)|\| `(?<name>sm_[^`]+)` \|.*)$/gmu;

/** The plugins setup.sh builds from game/server/plugins, without `.sp`. */
export function hubPlugins(): string[] {
	const setup = readFileSync(join(ROOT, "game/server/setup.sh"), "utf8");
	const loop = HUB_LOOP_RE.exec(setup)?.groups?.names;
	if (!loop) {
		throw new Error("game/server/setup.sh: the TITAN_HUB_PLUGINS loop moved");
	}
	const lists = [...setup.matchAll(OWN_RE)].map((m) => m.groups?.names ?? "");
	const names = [...lists, loop]
		.flatMap((list) => list.split(SPACES_RE))
		.filter((name) => PLUGIN_NAME_RE.test(name));
	return [...new Set(names)].sort();
}

/** The registrations of one source text; one behind `!CommandExists` is no overlap. */
export function hubFileRegs(plugin: string, rel: string, text: string): Reg[] {
	const code = stripComments(text);
	const out: Reg[] = [];
	const re = plugin === "sm_dev_cmds" ? DEV_REG_RE : REG_RE;
	for (const m of code.matchAll(re)) {
		const { fn = "", name = "", callback = "" } = m.groups ?? {};
		const guard = FREE_GUARD_RE.exec(code.slice(0, m.index ?? 0));
		if (guard?.groups?.name === name) {
			continue;
		}
		out.push({
			kind: "command",
			name,
			plugin: `hub:${plugin}`,
			where: `${rel}:${lineOf(code, m.index ?? 0)}`,
			detail: `${fn} → ${callback}`,
		});
	}
	return out;
}

/** `<dir>/<name>.sp` and the .sp files of the folder beside it. */
function hubPluginRegs(dir: string, name: string): Reg[] {
	const files = [`${dir}/${name}.sp`];
	if (existsSync(join(ROOT, dir, name))) {
		for (const file of readdirSync(join(ROOT, dir, name)).sort()) {
			if (SP_EXT_RE.test(file)) {
				files.push(`${dir}/${name}/${file}`);
			}
		}
	}
	return files.flatMap((rel) =>
		hubFileRegs(name, rel, readFileSync(join(ROOT, rel), "utf8"))
	);
}

/** Every command the Hub plugins built by setup.sh register. */
export function hubRegs(): Reg[] {
	const umc = readdirSync(join(ROOT, HUB_PLUGINS, "umc"))
		.filter((file) => SP_EXT_RE.test(file))
		.map((file) => file.replace(SP_EXT_RE, ""))
		.sort();
	return [
		...hubPlugins().flatMap((name) => hubPluginRegs(HUB_PLUGINS, name)),
		...umc.flatMap((name) => hubPluginRegs(`${HUB_PLUGINS}/umc`, name)),
	];
}

/** The commands of one snapshot file whose name is in `titan` (lower case). */
function snapshotRegs(file: string, titan: ReadonlySet<string>): Reg[] {
	const text = readFileSync(join(ROOT, file), "utf8");
	const out: Reg[] = [];
	let plugin = "";
	for (const m of text.matchAll(LIVE_LINE_RE)) {
		plugin = m.groups?.plugin ?? plugin;
		const name = m.groups?.name ?? "";
		if (titan.has(name.toLowerCase())) {
			out.push({
				kind: "command",
				name,
				plugin: `live:${plugin}`,
				where: `${file}:${lineOf(text, m.index ?? 0)}`,
				detail: "live server",
			});
		}
	}
	return out;
}

/** The snapshot's commands whose name is in `titan` (lower case). */
export function liveRegs(titan: ReadonlySet<string>): Reg[] {
	return LIVE_SNAPSHOTS.flatMap((file) => snapshotRegs(file, titan));
}
