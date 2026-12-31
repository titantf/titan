/**
 * The game modes of the Multi-Mod server, read from its map configs
 * (game/custom/hub/map-cfg) for the import in Admin > Servers > Server
 * templates (titantf/titan#690). The API image has no game folder, so the
 * modes are written to a generated file by `bun run docs:gen`.
 *
 * A map runs every config whose file name starts its name, so what a map gets
 * is what its longest file name gets. Each file name becomes a `name*` entry
 * and holds the outcome for it: `exec` is followed, and what a config takes
 * back with unload_gamemodes.cfg is gone. File names of one server type share
 * one mode, which holds what they have in common; the rest is under the maps.
 *
 * unload_gamemodes.cfg itself, the clean-up before every map, is in no mode:
 * a game server undoes a mode by itself when its map ends.
 */
import {
	type ParsedConfig,
	parseConfigText,
} from "../../packages/contracts/src/staff-server-config-text";
import type {
	ConfigMap,
	ConfigPart,
} from "../../packages/contracts/src/staff-server-configs";
import type { MultiModMode } from "../../packages/contracts/src/staff-server-multi-mod";
import { ALL, configsFor, lines, tokens } from "./map-cfg-loader";

export const MULTI_MOD_FILE =
	"packages/contracts/src/staff-server-multi-mod.generated.ts";

const FOLDER = "sourcemod/map-cfg/";
const RESET = "unload_gamemodes.cfg";
const SPACES_RE = /\s+/gu;
const TYPE = "setting sm_servertype";
/** Modes whose configs give no server type, by folder. */
const NAMES: Record<string, string> = { ma: "Machine Attacks" };

interface Entry {
	name: string;
	value: string | boolean;
}
type State = Map<string, Entry>;

interface Outcome {
	leftOut: Set<string>;
	state: State;
}
interface Prefix extends Outcome {
	folder: string;
	prefix: string;
}

const compare = (a: string, b: string) => (a < b ? -1 : Number(a > b));
const baseName = (rel: string) =>
	rel.slice(rel.lastIndexOf("/") + 1, -4).toLowerCase();

/** The map config a line runs; null for any other line. */
function followed(line: string): string | null {
	const [command, file] = tokens(line.trim());
	return command === "exec" && file?.startsWith(FOLDER)
		? file.slice(FOLDER.length)
		: null;
}

function entriesOf({ plugins, settings }: ParsedConfig): [string, Entry][] {
	return [
		...plugins.map(({ name, on }): [string, Entry] => [
			`plugin ${name.toLowerCase()}`,
			{ name, value: on },
		]),
		...settings.map(({ name, value }): [string, Entry] => [
			`setting ${name.toLowerCase()}`,
			{ name, value },
		]),
	];
}

const RESET_KEYS = entriesOf(parseConfigText(lines(RESET).join("\n"))).map(
	([key]) => key
);

function run({ leftOut, state }: Outcome, rel: string, depth = 0): void {
	if (depth > 8) {
		throw new Error(`exec loop at ${rel}`);
	}
	if (rel === RESET) {
		for (const key of RESET_KEYS) {
			state.delete(key);
		}
		return;
	}
	for (const line of lines(rel)) {
		const next = followed(line);
		if (next) {
			run({ leftOut, state }, next, depth + 1);
			continue;
		}
		const parsed = parseConfigText(line);
		for (const [key, entry] of entriesOf(parsed)) {
			state.set(key, entry);
		}
		for (const skipped of parsed.skipped) {
			leftOut.add(`${rel}: ${skipped.replaceAll(SPACES_RE, " ")}`);
		}
	}
}

/** File names that only other configs run, such as minigame.cfg. */
function helpers(): Set<string> {
	const files = ALL.flatMap((rel) =>
		lines(rel).flatMap((line) => followed(line) ?? [])
	);
	return new Set(files.filter((rel) => !baseName(rel).endsWith("_")));
}

function prefixes(): Prefix[] {
	const shared = helpers();
	const names = new Map<string, string>();
	for (const rel of ALL.toSorted(compare)) {
		if (!(rel.includes("load_") || shared.has(rel))) {
			names.set(baseName(rel), rel.slice(0, rel.indexOf("/")));
		}
	}
	return [...names]
		.map(([prefix, folder]) => {
			const outcome: Outcome = { leftOut: new Set(), state: new Map() };
			for (const rel of configsFor(prefix)) {
				run(outcome, rel);
			}
			return { ...outcome, folder, prefix };
		})
		.toSorted((a, b) => compare(a.prefix, b.prefix));
}

const covers = (state: State, base: State) =>
	[...base.keys()].every((key) => state.has(key));

const inCommon = (state: State, base: State) =>
	[...base].filter(([key, { value }]) => state.get(key)?.value === value)
		.length;

/** How many lines a mode saves when `base` is what its maps have in common. */
function saved(base: State, list: readonly Prefix[]): number {
	return list
		.filter(({ state }) => covers(state, base))
		.reduce((sum, { state }) => sum + inCommon(state, base), -base.size);
}

function pickBase(list: readonly Prefix[]): Prefix {
	return list.reduce((best, one) =>
		saved(one.state, list) > saved(best.state, list) ? one : best
	);
}

/** What `state` has over `base`, or all of it. */
function partOf(state: State, base: State = new Map()): ConfigPart {
	const own = [...state]
		.filter(([key, { value }]) => base.get(key)?.value !== value)
		.map(([, entry]) => entry);
	return {
		plugins: own.flatMap(({ name, value }) =>
			typeof value === "boolean" ? [{ name, on: value }] : []
		),
		settings: own.flatMap(({ name, value }) =>
			typeof value === "string" ? [{ name, value }] : []
		),
	};
}

const isEmpty = (part: ConfigPart) =>
	part.plugins.length + part.settings.length === 0;

/** The longest other file name a prefix starts with: its maps ran that one. */
const parentOf = (prefix: string, list: readonly Prefix[]) =>
	list
		.filter((one) => one.prefix !== prefix && prefix.startsWith(one.prefix))
		.toSorted((a, b) => b.prefix.length - a.prefix.length)[0];

function modeOf(
	name: string,
	base: Prefix,
	members: readonly Prefix[],
	everything: readonly Prefix[]
): MultiModMode {
	const matches: string[] = [];
	const maps: ConfigMap[] = [];
	const partFor = ({ state }: Prefix) => partOf(state, base.state);
	for (const member of members) {
		const { prefix } = member;
		const part = partFor(member);
		const parent = parentOf(prefix, everything);
		const same =
			parent &&
			members.includes(parent) &&
			JSON.stringify(partFor(parent)) === JSON.stringify(part);
		if (same) {
			continue;
		}
		matches.push(`${prefix}*`);
		// An entry without lines keeps a shorter one of the mode off these maps.
		if (
			!isEmpty(part) ||
			maps.some(({ map }) => prefix.startsWith(map.slice(0, -1)))
		) {
			maps.push({ map: `${prefix}*`, ...part });
		}
	}
	const folders = [...new Set(members.map(({ folder }) => folder))];
	const leftOut = [...new Set(members.flatMap((one) => [...one.leftOut]))];
	return {
		description: [
			`From the Multi-Mod files: map-cfg/${folders.toSorted(compare).join(", ")}.`,
			...(leftOut.length > 0 ? [`Left out: ${leftOut.join("; ")}.`] : []),
		].join(" "),
		leftOut,
		maps,
		matches,
		name,
		...partOf(base.state),
	};
}

/** Every game mode of the Multi-Mod files, by name. */
export function multiModModes(): MultiModMode[] {
	const everything = prefixes();
	const byType = Map.groupBy(everything, ({ folder, state }) =>
		String(state.get(TYPE)?.value ?? NAMES[folder] ?? folder)
	);
	const modes: MultiModMode[] = [];
	for (const [type, list] of byType) {
		let left = list;
		while (left.length > 0) {
			const base = pickBase(left);
			const members = left.filter(({ state }) => covers(state, base.state));
			const name = left === list ? type : `${type} (${base.prefix})`;
			modes.push(modeOf(name, base, members, everything));
			left = left.filter((one) => !members.includes(one));
		}
	}
	return modes.toSorted((a, b) => compare(a.name, b.name));
}

const HEAD = [
	"// GENERATED by `bun run docs:gen` (scripts/game/multi-mod-modes.ts) from",
	"// game/custom/hub/map-cfg. Do not edit by hand.",
	'import type { MultiModMode } from "./staff-server-multi-mod";',
	"",
	"export const MULTI_MOD_MODES: readonly MultiModMode[] = ",
].join("\n");

// One mode per line, so the file stays short and a diff names the mode.
export const renderMultiModModes = () =>
	`${HEAD}[\n${multiModModes()
		.map((mode) => `\t${JSON.stringify(mode)},\n`)
		.join("")}];\n`;
