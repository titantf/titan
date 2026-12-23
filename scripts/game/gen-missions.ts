/**
 * Mission list generator: `bun run game:missions`.
 *
 * Reads what titan-mvm plays (TF2's own missions from titan-mvm/mission.sp and
 * the popfiles of game/custom/mvm that setup.sh installs) and writes the list
 * the map pool editor of the admin panel shows. Maps, names, difficulties and
 * wave counts follow the in-game mission menu (titan-mvm/catalog.sp), so staff
 * switch off the same missions players see.
 *
 * Missions of game/custom/mvm/missions-pulled.txt are left out, as titan-mvm
 * leaves them out (titantf/titan#708).
 *
 * It also writes ./mission-renames.json from game/custom/mvm/mission-renames.txt
 * (the old names of renamed missions, titantf/titan#1151), and the list of the
 * missions only the servers have (./archive-missions), and the names of the
 * Workshop maps in the Hub's map cycle (./workshop-names).
 *
 * Run it after adding, removing or renaming popfiles. `--check` writes nothing
 * and exits 1 when a committed file is out of date.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type {
	MissionTier,
	PoolMission,
} from "../../packages/contracts/src/staff-map-pools";
import {
	MISSION_TIER_LABELS,
	MISSION_TIERS,
} from "../../packages/contracts/src/staff-map-pools";
import {
	ARCHIVE_JSON_PATH,
	ARCHIVE_PATH,
	buildArchive,
} from "./archive-missions";
import {
	RENAMES_JSON_PATH,
	RENAMES_PATH,
	readRenameMaps,
	readRenames,
	renderRenames,
} from "./mission-renames";
import {
	readWorkshopNames,
	renderWorkshopNames,
	WORKSHOP_CYCLE_PATH,
	WORKSHOP_NAMES_PATH,
} from "./workshop-names";

export const MISSIONS_PATH =
	"apps/server/src/services/servers/map-pools/missions.json";
const ROTATION_PATH = "game/server/rotations/mvm.txt";
const MISSION_SP_PATH =
	"game/tf/addons/sourcemod/scripting/titan-mvm/mission.sp";
export const PULLED_PATH = "game/custom/mvm/missions-pulled.txt";
const POPFILE_FOLDERS = [
	// tf/custom/potato-memes: the game reads it before scripts/population (#962).
	"game/custom/mvm/potato-memes/scripts/population",
	"game/custom/mvm/population",
	"game/custom/mvm/population-community",
];
const ROOT = join(import.meta.dir, "..", "..");

const STOCK_ROW =
	/\{ "(?<name>mvm_[^"]+)", "(?<label>[^"]+)", "(?<tier>[^"]+)" \}/gu;
const POPFILE = /^mvm_.*\.pop$/iu;
const LEADING_DIGITS = /^\d+/u;
const TRAILING_DIGITS = /\d+$/u;
const LEADING_UNDERSCORES = /^_+/u;
const NEWLINE = /\r?\n/u;
/** A quoted string, a brace or a bare word. */
const TOKEN = /"[^"]*"?|[{}]|[^\s{}"]+/gu;

/** include/titan/difficulty.inc Titan_TierOfWord: the difficulty a word of the file name means. */
export function tierOf(word: string): MissionTier {
	const text = word
		.replace(LEADING_DIGITS, "")
		.replace(TRAILING_DIGITS, "")
		.toLowerCase();
	switch (text) {
		case "":
			return word === "666" ? "666" : "other";
		case "nor":
		case "norm":
		case "normal":
		case "easy":
			return "normal";
		case "int":
		case "intermediate":
			return "intermediate";
		case "adv":
		case "advanced":
			return "advanced";
		case "exp":
		case "expert":
			return "expert";
		default:
			return "other";
	}
}

function wordLabel(word: string, tier: MissionTier | null): string {
	const number = TRAILING_DIGITS.exec(word)?.[0] ?? "";
	const letters = number ? word.slice(0, -number.length) : word;
	if (!letters) {
		return number;
	}
	const text = tier
		? MISSION_TIER_LABELS[tier]
		: letters.charAt(0).toUpperCase() + letters.slice(1);
	return number ? `${text} ${number}` : text;
}

/** catalog.sp Catalog_Describe: name and difficulty from the file name. */
export function describePopfile(
	map: string,
	name: string
): { label: string; tier: MissionTier } {
	const rest = name.slice(map.length).replace(LEADING_UNDERSCORES, "");
	if (!rest) {
		return { label: "Default mission", tier: "other" };
	}
	const words = rest.split("_");
	// "666" is a difficulty only in front: adv_666_hell_overdrive is Advanced.
	const at = words.findIndex((word, n) => {
		const tier = tierOf(word);
		return tier !== "other" && (tier !== "666" || n === 0);
	});
	const tier = at === -1 ? "other" : tierOf(words[at] ?? "");
	const label = words
		.map((word, n) => wordLabel(word, n === at ? tier : null))
		.filter((word, n) => word && !(n === 0 && at === 0 && words.length > 1))
		.join(" ");
	return { label, tier };
}

/**
 * catalog.sp Catalog_CountWaves: the "Wave" blocks right below the root block.
 * The last word before a brace names the block; it may be on an earlier line.
 */
export function countWaves(popfile: string): number {
	let depth = 0;
	let waves = 0;
	let word = "";
	for (const line of popfile.split(NEWLINE)) {
		const code = withoutComment(line);
		for (const [token] of code.matchAll(TOKEN)) {
			if (token === "{") {
				waves += depth === 1 && word.toLowerCase() === "wave" ? 1 : 0;
				depth += 1;
				word = "";
			} else if (token === "}") {
				depth -= 1;
				word = "";
			} else {
				word = token.replaceAll('"', "");
			}
		}
	}
	return waves;
}

/** A line up to `//`, which inside quotes is text. */
function withoutComment(line: string): string {
	let quoted = false;
	for (let i = 0; i < line.length; i += 1) {
		if (line[i] === '"') {
			quoted = !quoted;
		} else if (!quoted && line.startsWith("//", i)) {
			return line.slice(0, i);
		}
	}
	return line;
}

/** missions-pulled.txt: a popfile name per line, then `//` and why; lower case. */
export function readPulled(text: string): Set<string> {
	return new Set(
		text
			.split(NEWLINE)
			.map((line) => withoutComment(line).trim().toLowerCase())
			.filter(Boolean)
	);
}

/** The map a popfile belongs to: the longest one its name starts with. */
export function mapOfPopfile(
	maps: readonly string[],
	name: string
): string | null {
	const key = name.toLowerCase();
	let best: string | null = null;
	for (const map of maps) {
		const start = map.toLowerCase();
		if (
			start.length > (best?.length ?? 0) &&
			(key === start || key.startsWith(`${start}_`))
		) {
			best = map;
		}
	}
	return best;
}

export const byTierThenLabel = (a: PoolMission, b: PoolMission) =>
	MISSION_TIERS.indexOf(a.tier) - MISSION_TIERS.indexOf(b.tier) ||
	compare(a.label.toLowerCase(), b.label.toLowerCase()) ||
	compare(a.name, b.name);

function compare(a: string, b: string): number {
	if (a === b) {
		return 0;
	}
	return a < b ? -1 : 1;
}

/** The Mann vs. Machine maps of the rotation, as written there. */
export function readMaps(root = ROOT): string[] {
	return readFileSync(join(root, ROTATION_PATH), "utf8")
		.split(NEWLINE)
		.map((line) => withoutComment(line).trim())
		.filter((map) => map.toLowerCase().startsWith("mvm_"));
}

/** Lower-case map name to its missions, easiest first, read from the repo. */
export function buildMissions(root = ROOT): Map<string, PoolMission[]> {
	const read = (path: string) => readFileSync(join(root, path), "utf8");
	const maps = readMaps(root);
	const pulled = readPulled(read(PULLED_PATH));
	const out = new Map<string, PoolMission[]>();
	const add = (name: string, describe: (map: string) => PoolMission) => {
		if (pulled.has(name.toLowerCase())) {
			return;
		}
		const map = mapOfPopfile(maps, name);
		if (!map) {
			throw new Error(`No map of ${ROTATION_PATH} for the mission ${name}`);
		}
		const key = map.toLowerCase();
		const list = out.get(key) ?? [];
		if (!list.some((m) => m.name.toLowerCase() === name.toLowerCase())) {
			out.set(key, [...list, describe(map)]);
		}
	};
	for (const { groups } of read(MISSION_SP_PATH).matchAll(STOCK_ROW)) {
		const { label = "", name = "", tier = "" } = groups ?? {};
		add(name, () => ({ label, name, tier: tierOf(tier), waves: 0 }));
	}
	for (const folder of POPFILE_FOLDERS) {
		for (const file of readdirSync(join(root, folder)).toSorted()) {
			if (!POPFILE.test(file)) {
				continue;
			}
			const name = file.slice(0, -".pop".length);
			add(name, (map) => ({
				...describePopfile(map, name),
				name,
				waves: countWaves(read(`${folder}/${file}`)),
			}));
		}
	}
	for (const list of out.values()) {
		list.sort(byTierThenLabel);
	}
	return out;
}

/** One line per map, so a new popfile is a one-line diff. */
export function renderMissions(missions: Map<string, PoolMission[]>): string {
	const table: Record<string, string> = {};
	for (const map of [...missions.keys()].toSorted()) {
		table[map] = (missions.get(map) ?? [])
			.map((m) => [m.name, m.tier, m.waves, m.label].join("|"))
			.join("; ");
	}
	return `${JSON.stringify(table, null, 2)}\n`;
}

if (import.meta.main) {
	const renamesText = readFileSync(join(ROOT, RENAMES_PATH), "utf8");
	const renameMaps = [...readMaps(), ...readRenameMaps(renamesText)];
	const missions = buildMissions();
	const archive = buildArchive(
		readFileSync(join(ROOT, ARCHIVE_PATH), "utf8"),
		missions,
		readPulled(readFileSync(join(ROOT, PULLED_PATH), "utf8"))
	);
	const outputs = [
		{ path: MISSIONS_PATH, text: renderMissions(missions) },
		{ path: ARCHIVE_JSON_PATH, text: renderMissions(archive) },
		{
			path: RENAMES_JSON_PATH,
			text: renderRenames(renameMaps, readRenames(renamesText)),
		},
		{
			path: WORKSHOP_NAMES_PATH,
			text: renderWorkshopNames(
				readWorkshopNames(readFileSync(join(ROOT, WORKSHOP_CYCLE_PATH), "utf8"))
			),
		},
	];
	let stale = false;
	for (const { path, text } of outputs) {
		const file = join(ROOT, path);
		if (!process.argv.includes("--check")) {
			writeFileSync(file, text);
			console.log(`Wrote ${path}`);
		} else if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== text) {
			console.error(`${path} is out of date: bun run game:missions`);
			stale = true;
		}
	}
	if (stale) {
		process.exit(1);
	}
}
