/**
 * Weapondex data generator (#4586): `bun run game:robot-weapons`.
 *
 * Reads what every robot of every mission carries, with the mission's own stats
 * and names, templates and `#base` files filled in. The site shows it on
 * /weapons, so no list is kept by hand. Run it after a change to a popfile in
 * game/custom/mvm, then commit; ./gen-robot-weapons.test.ts fails until then.
 *
 * Some missions have no file in this repo: TF2's own and the archive
 * (game/custom/mvm/missions-archive.txt says why). Their rows stay as they are
 * committed, unless a folder has the files:
 *
 *   --pops <folder>  popfiles from elsewhere: a server's tf/scripts/population.
 *                    With TF2's robot_standard.pop in it, TF2's own robot
 *                    templates are read again too.
 *   --tf <folder>    Team Fortress 2/tf: reads TF2's weapons again. After a TF2
 *                    update, and when a mission names an item for the first time.
 *   --check          writes nothing, exits 1 when a file is out of date.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { WEAPON_POOL } from "../../apps/server/src/services/inventory/random-weapons/pool";
import {
	isKey,
	type KvNode,
	parseKv,
} from "../../packages/contracts/src/mvm/keyvalues";
import { SHIPPED_BASES } from "../../packages/contracts/src/mvm/mission";
import {
	kids,
	type WeaponBook,
} from "../../packages/contracts/src/mvm/robot-loadout";
import {
	type TemplateRows,
	templateFiles,
	templateRows,
	templatesOfRows,
} from "../../packages/contracts/src/mvm/robot-templates";
import {
	robotsText,
	type WeaponRows,
	weaponBook,
	weaponRow,
	weaponsOfRows,
} from "../../packages/contracts/src/mvm/robot-weapon-rows";
import {
	type MissionSources,
	readMissionWeapons,
} from "../../packages/contracts/src/mvm/robot-weapons";
import { ARCHIVE_JSON_PATH } from "./archive-missions";
import { MISSIONS_PATH } from "./gen-missions";
import { readGameText } from "./gen-taunts";
import { parseKeyValues } from "./keyvalues";
import { readTf2Items } from "./tf2-weapons";

const FOLDER = "apps/server/src/services/weapondex";
export const TF2_WEAPONS_PATH = `${FOLDER}/tf2-weapons.json`;
export const TF2_ROBOTS_PATH = `${FOLDER}/tf2-robots.json`;
export const ROBOT_WEAPONS_PATH = `${FOLDER}/robot-weapons.json`;

/** In the order the game looks for them (gen-missions.ts). */
const POPFILE_FOLDERS = [
	"game/custom/mvm/potato-memes/scripts/population",
	"game/custom/mvm/population",
	"game/custom/mvm/population-community",
];
const ROOT = join(import.meta.dir, "..", "..");

export interface Tf2WeaponsFile {
	/** Items of missions that are no weapon: hats. */
	others: string[];
	weapons: WeaponRows;
}
/**
 * The robots of each mission (`robotsText`), by its name in lower case. One
 * with the same robots as an earlier one, often a newer version of the map, is
 * `=` and that one's name.
 */
export type RobotWeaponsFile = Record<string, string>;

export interface MissionFaults {
	/** Missions without a file and without a committed row. */
	absent: string[];
	/** `<mission>: <what>` for a base or template that no file has. */
	missing: string[];
	/** Items that are no weapon of TF2, with the missions that use them. */
	others: Map<string, string[]>;
}

export const readJson = <T>(path: string, root = ROOT): T =>
	JSON.parse(readFileSync(join(root, path), "utf8")) as T;

/** Most are UTF-8; an older one with bytes that are not is Latin-1. */
function readText(path: string): string {
	const bytes = readFileSync(path);
	const text = bytes.toString("utf8");
	return text.includes("\uFFFD") ? bytes.toString("latin1") : text;
}

/** Popfiles by name in lower case; the first folder that has one wins. */
export function readPopfiles(folders: readonly string[]): Map<string, string> {
	const files = new Map<string, string>();
	for (const folder of folders) {
		for (const file of readdirSync(folder)) {
			const name = file.toLowerCase();
			if (name.endsWith(".pop") && !files.has(name)) {
				files.set(name, readText(join(folder, file)));
			}
		}
	}
	return files;
}

export const repoPopfiles = (root = ROOT) =>
	readPopfiles(POPFILE_FOLDERS.map((folder) => join(root, folder)));

/** Every mission the servers can play, those of the archive too. */
export function missionNames(root = ROOT): string[] {
	return [MISSIONS_PATH, ARCHIVE_JSON_PATH]
		.flatMap((path) =>
			Object.values(readJson<Record<string, string>>(path, root))
		)
		.flatMap((row) => row.split("; "))
		.map((mission) => (mission.split("|")[0] ?? "").toLowerCase())
		.sort();
}

/** TF2's own robot templates, from its three files. */
function readTemplates(files: ReadonlyMap<string, string>): TemplateRows {
	return Object.fromEntries(
		SHIPPED_BASES.map((name) => {
			const parsed = parseKv(files.get(name) ?? "", { mend: true });
			const nodes: KvNode[] = parsed.ok ? parsed.file.nodes : [];
			const templates = nodes
				.flatMap(kids)
				.filter((node) => isKey(node, "templates"))
				.flatMap(kids);
			if (templates.length === 0) {
				throw new Error(`no robot templates in ${name}`);
			}
			return [name, templateRows(templates)];
		})
	);
}

/**
 * What the reader needs. The files of TF2's templates are written from the rows,
 * so that a run without the game's files reads the same.
 */
export function missionSources(
	book: WeaponBook,
	files: ReadonlyMap<string, string>,
	templates: TemplateRows
): MissionSources {
	const shipped = templatesOfRows(templates);
	return {
		book,
		files: new Map([...files, ...templateFiles(shipped)]),
		shipped,
	};
}

/** A committed mission's robots, those of its twin when it only names one. */
function textOf(name: string, file: RobotWeaponsFile): string | undefined {
	const text = file[name];
	return text?.startsWith("=") ? file[text.slice(1)] : text;
}

/** Every mission's robots from its file, or as committed when it has none. */
export function buildRobotWeapons(
	names: readonly string[],
	sources: MissionSources,
	committed: RobotWeaponsFile
): { faults: MissionFaults; missions: RobotWeaponsFile } {
	const faults: MissionFaults = { absent: [], missing: [], others: new Map() };
	const missions: RobotWeaponsFile = {};
	const twins = new Map<string, string>();
	for (const name of names) {
		const file = sources.files.get(`${name}.pop`);
		const read = file === undefined ? null : readMissionWeapons(file, sources);
		const text = read ? robotsText(read.robots) : textOf(name, committed);
		if (text === undefined) {
			faults.absent.push(name);
			continue;
		}
		const twin = twins.get(text);
		missions[name] = twin === undefined ? text : `=${twin}`;
		if (twin === undefined) {
			twins.set(text, name);
		}
		for (const what of [
			...(read?.missingBases ?? []),
			...(read?.missingTemplates ?? []),
		]) {
			faults.missing.push(`${name}: ${what}`);
		}
		for (const item of read?.others ?? []) {
			faults.others.set(item, [...(faults.others.get(item) ?? []), name]);
		}
	}
	return { faults, missions };
}

/** One entry per line, so a changed mission is a change of one line. */
export function renderLines(entries: Readonly<Record<string, unknown>>) {
	const lines = Object.entries(entries).map(
		([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`
	);
	return `{\n${lines.join(",\n")}\n}\n`;
}

export function renderTf2Weapons({ others, weapons }: Tf2WeaponsFile): string {
	const rows = renderLines(weapons).trimEnd();
	return `{\n"others": ${JSON.stringify(others)},\n"weapons": ${rows}\n}\n`;
}

function flags(name: string): string[] {
	const args = process.argv.slice(2);
	return args.filter((_, at) => args[at - 1] === name);
}

/** TF2's items, and every name of one that is no weapon. */
function tf2Weapons(tf: string | undefined): {
	book: WeaponBook;
	others: string[];
	weapons: WeaponRows;
} {
	if (!tf) {
		const { others, weapons } = readJson<Tf2WeaponsFile>(TF2_WEAPONS_PATH);
		const book = weaponBook(weaponsOfRows(weapons).values());
		return { book, others, weapons };
	}
	const { others, weapons } = readTf2Items(
		parseKeyValues(readGameText(join(tf, "scripts/items/items_game.txt"))),
		parseKeyValues(readGameText(join(tf, "resource/tf_english.txt"))),
		new Set(WEAPON_POOL.map(({ defindex }) => defindex))
	);
	return {
		book: weaponBook(weapons),
		others,
		weapons: Object.fromEntries(
			weapons.map(({ id, ...weapon }) => [String(id), weaponRow(weapon)])
		),
	};
}

/**
 * The names of `used` that are hats of TF2, and the ones it does not know. The
 * committed hats stay: a mission without a file may have them.
 */
export function sortOthers(
	used: Iterable<string>,
	known: readonly string[],
	committed: readonly string[] = []
): { hats: string[]; unknown: string[] } {
	const names = new Map(known.map((name) => [name.toLowerCase(), name]));
	const hats = new Set(committed);
	const unknown = new Set<string>();
	for (const item of used) {
		const name = names.get(item.toLowerCase());
		if (name === undefined) {
			unknown.add(item);
		} else {
			hats.add(name);
		}
	}
	return { hats: [...hats].sort(), unknown: [...unknown].sort() };
}

/** Writes the files, or with `--check` says whether one is out of date. */
function save(files: Readonly<Record<string, string>>): boolean {
	let isCurrent = true;
	for (const [path, text] of Object.entries(files)) {
		const file = join(ROOT, path);
		if (!process.argv.includes("--check")) {
			writeFileSync(file, text);
			console.log(`Wrote ${path} (${Math.round(text.length / 1024)} KB)`);
		} else if (readFileSync(file, "utf8") !== text) {
			console.error(`${path} is out of date: bun run game:robot-weapons`);
			isCurrent = false;
		}
	}
	return isCurrent;
}

/** A committed file; `none` before the first run. */
const committedOr = <T>(path: string, none: T): T =>
	existsSync(join(ROOT, path)) ? readJson<T>(path) : none;

function main(): void {
	const [tf] = flags("--tf");
	const files = new Map([...readPopfiles(flags("--pops")), ...repoPopfiles()]);
	const templates = files.has(SHIPPED_BASES[0])
		? readTemplates(files)
		: readJson<TemplateRows>(TF2_ROBOTS_PATH);
	const items = tf2Weapons(tf);
	const { faults, missions } = buildRobotWeapons(
		missionNames(),
		missionSources(items.book, files, templates),
		committedOr<RobotWeaponsFile>(ROBOT_WEAPONS_PATH, {})
	);
	const { hats, unknown } = sortOthers(
		faults.others.keys(),
		items.others,
		committedOr<Tf2WeaponsFile>(TF2_WEAPONS_PATH, { others: [], weapons: {} })
			.others
	);
	const isCurrent = save({
		[ROBOT_WEAPONS_PATH]: renderLines(missions),
		[TF2_ROBOTS_PATH]: renderLines(templates),
		[TF2_WEAPONS_PATH]: renderTf2Weapons({
			others: hats,
			weapons: items.weapons,
		}),
	});
	console.log(
		`${Object.keys(missions).length} missions, ${files.size} popfiles read`
	);
	for (const name of faults.absent) {
		console.warn(`${name}: no popfile, use --pops`);
	}
	for (const what of faults.missing) {
		console.warn(`${what} is in no file`);
	}
	for (const item of unknown) {
		const where = faults.others.get(item)?.join(", ");
		console.warn(`"${item}" is no item of TF2: ${where}`);
	}
	if (!isCurrent) {
		process.exit(1);
	}
}

if (import.meta.main) {
	main();
}
