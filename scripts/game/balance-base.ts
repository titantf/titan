// The weapon lists that players and staff change on the website (#1706), taken
// out of the config files the game reads: skins and Botkillers that share their
// stats are one weapon. The website, the vote and the version history all show
// this list; a version (`balance_versions`) holds only what differs from it.
//
// The subtitles of the Machine Attacks maps are such a list too: ma-subtitles/
// has a file for each map, a line break as one character.
//
// `bun run balance:base` writes the JSON in packages/contracts/src/balance/base;
// ./balance-base.test.ts fails when a config changed and the files did not.
// It also writes the weapon tables of the docs (./balance-docs.ts).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { BASE_BANS } from "../../packages/contracts/src/balance/base-bans";
import { BAN, isBanList } from "../../packages/contracts/src/balance/lists";

const ROOT = join(import.meta.dir, "..", "..");
const CONFIGS = join(ROOT, "game", "tf", "addons", "sourcemod", "configs");
const SUBTITLES = join(ROOT, "game", "custom", "mvm", "maps_translation");
const OUT = join(ROOT, "packages", "contracts", "src", "balance", "base");

/** The website's list and the config file it starts from. */
export const BASES = {
	ff2: "x10.vshff2.txt",
	/** Only its names and item ids: a ban list says what is banned. */
	"ma-bans": "x1000.default.txt",
	x10: "x10.default.txt",
	x1000: "x1000.default.txt",
	"x1000-mvm": "x1000.mvm.txt",
	"x1000-pvp": "x1000.pvp.txt",
} as const;
type BaseId = keyof typeof BASES;

/** A list whose file leaves out some names has them from this one. */
const NAMES: Partial<Record<BaseId, BaseId>> = { ff2: "x10" };
/** Weapon classes that no list has a name for: they stand for several weapons. */
const CLASS_NAMES: readonly (readonly [string, string])[] = [
	["tf_weapon_builder", "Other Sappers"],
	["tf_weapon_compound_bow", "Bows"],
	["tf_weapon_lunchbox_drink", "Drinks"],
	["tf_weapon_shotgun", "Shotguns"],
	["tf_weapon_sword", "Swords"],
];

const TOKEN = /"([^"]*)"|([{}])/gu;
const COMMENT = /\/\/(.*)$/u;
const SPACES = /\s+/gu;

interface Weapon {
	attributes: [string, string][];
	/** Item id or weapon class, as the game looks it up. */
	key: string;
	name: string;
}

/** "" is 0 and ".2" is 0.2 to the game's StringToFloat; written out here. */
export const plainNumber = (value: string): string =>
	value.trim() === "" ? "0" : String(Number(value));

/**
 * What the game has after it read a list: of two blocks for one weapon, or two
 * lines for one attribute, the later one counts.
 */
function lastWins(weapons: readonly Weapon[]): Weapon[] {
	const byKey = new Map(weapons.map((weapon) => [weapon.key, weapon]));
	return [...byKey.values()].map((weapon) => ({
		...weapon,
		attributes: [
			...new Map(
				weapon.attributes.map((row) => [row[0].toLowerCase(), row])
			).values(),
		],
	}));
}

/** Every weapon of a list in file order, its name from the comment beside it. */
export function readWeapons(
	text: string,
	names?: ReadonlyMap<string, string>
): Weapon[] {
	const weapons: Weapon[] = [];
	let depth = 0;
	let key: string | null = null;
	let name = "";
	for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
		const comment = COMMENT.exec(line)?.[1]?.trim() ?? "";
		for (const [, word, brace] of line.replace(COMMENT, "").matchAll(TOKEN)) {
			if (brace) {
				depth += brace === "{" ? 1 : -1;
				if (brace === "{" && depth === 2 && key !== null) {
					weapons.push({
						attributes: [],
						key,
						name: name || names?.get(key) || key,
					});
				}
				key = null;
			} else if (depth === 2 && key !== null) {
				weapons.at(-1)?.attributes.push([key, plainNumber(word ?? "")]);
				key = null;
			} else {
				key = word ?? "";
				name = comment;
			}
		}
	}
	return lastWins(weapons);
}

const RESKIN = /^(.*?) Reskin, ?(.*)$/u;
const CLASS = /^\((\w+)\) (.*)$/u;
const NICKNAME = / (?:FaN|GRU|KGB)$/u;
const COPY = /^(?:Strange|Festive) |^\w+ Botkiller | Mk\.? ?I+$/gu;
const THE = /^The /u;

/** The weapon a skin, Strange or Botkiller is a copy of: "Bat". */
export function plainName(name: string): string {
	const clean = name.replace(SPACES, " ").trim();
	const [, of, own] = RESKIN.exec(clean) ?? [];
	const reskin = of === "Stock Melee" ? own : of;
	const weapon = of === undefined ? clean : reskin;
	return (weapon ?? clean)
		.replaceAll(COPY, "")
		.replace(CLASS, "$2 ($1)")
		.replace(THE, "")
		.replace(NICKNAME, "")
		.trim();
}

/** Its own name, for a copy whose stats differ: "Festive Wrangler". */
const ownName = (name: string): string =>
	name
		.replace(SPACES, " ")
		.replace(RESKIN, "$1 (skins)")
		.replace(NICKNAME, "")
		.trim();

/** The list as lines, one a weapon: `name | keys | attribute=value | …`. */
export function baseLines(
	text: string,
	names?: ReadonlyMap<string, string>
): string[] {
	const groups = new Map<string, Weapon[]>();
	for (const weapon of readWeapons(text, names)) {
		const stats = weapon.attributes.map((row) => row.join("=")).sort();
		const same = [plainName(weapon.name), ...stats].join("|");
		groups.set(same, [...(groups.get(same) ?? []), weapon]);
	}
	const taken = new Set<string>();
	return [...groups.values()].map((weapons) => {
		const [first] = weapons as [Weapon];
		const plain = plainName(first.name);
		const name =
			[plain, ownName(first.name)].find((option) => !taken.has(option)) ??
			`${plain} (${first.key})`;
		taken.add(name);
		return [
			name,
			weapons.map(({ key }) => key).join(","),
			...first.attributes.map((row) => row.join("=")),
		].join(" | ");
	});
}

/** "Bonk!" and "Bonk" are one weapon. */
const LETTERS = /[^a-z0-9]/gu;
/** A stock weapon's class, its strange copy, or a class's own shotgun. */
const STOCK = /^(?:tf_.*|9|1[0-2]|19\d|20\d|21[0-2]|1141)$/u;
/**
 * Items of the config that no player holds as one of three weapons: PDAs,
 * watches, Sappers, shields, boots and backpacks. By their first key.
 */
const NOT_WEAPONS = new Set(
	"25,57,59,60,131,133,231,297,405,406,444,608,642,735,810,933,947,1099,1102".split(
		","
	)
);

/**
 * The weapons a ban list can ban: `name | keys`, and `banned=1` on the ones
 * that are. Stock weapons are left out, a player gets one for a banned weapon.
 */
export function banLines(text: string): string[] {
	const groups = new Map<string, { keys: string[]; name: string }>();
	for (const { key, name: full } of readWeapons(text)) {
		const name = plainName(full);
		const id = name.toLowerCase().replaceAll(LETTERS, "");
		const group = groups.get(id) ?? { keys: [], name };
		group.keys.push(key);
		groups.set(id, group);
	}
	return [...groups.values()]
		.filter(
			({ keys }) =>
				!(keys.some((key) => STOCK.test(key)) || NOT_WEAPONS.has(keys[0] ?? ""))
		)
		.map(({ keys, name }) =>
			[
				name,
				keys.join(","),
				...(keys.some((key) => key in BASE_BANS)
					? [`${BAN.name}=${BAN.value}`]
					: []),
			].join(" | ")
		);
}

const config = (id: BaseId): string =>
	readFileSync(join(CONFIGS, BASES[id]), "utf8");

/** What the JSON file of a list must hold. */
export function baseFile(id: BaseId): string {
	if (isBanList(id)) {
		return `${JSON.stringify(banLines(config(id)), null, 2)}\n`;
	}
	const from = NAMES[id];
	const names = new Map<string, string>([
		...CLASS_NAMES,
		...(from ? readWeapons(config(from)) : []).map(
			({ key, name }) => [key, name] as const
		),
	]);
	return `${JSON.stringify(baseLines(config(id), names), null, 2)}\n`;
}

export const basePath = (id: BaseId): string => join(OUT, `${id}.json`);
/** The website's copy of one map's subtitles. */
export const subtitlePath = (map: string): string =>
	join(OUT, "ma-subtitles", `${map}.json`);

const SUBTITLE = /^\s*"([^"]+)"\s+"([^"]*)"\s*$/gmu;
const EPISODE = /_ep(\d+)([a-z0-9]*)_.*\.cfg$/u;
/** The first row of a file says what the others are. */
const HEADER = "GAME_TEXT";

/** The lines of one map's file by their names, "\\n" as a line break. */
export const subtitleLines = (text: string): Record<string, string> =>
	Object.fromEntries(
		[...text.matchAll(SUBTITLE)]
			.filter(([, key]) => key !== HEADER)
			.map(([, key = "", line = ""]) => [key, line.replaceAll("\\n", "\n")])
	);

/** The maps in the order of the story: 10, 10b, 11. */
export const byEpisode = (a: string, b: string): number => {
	const [, one = "", oneB = ""] = EPISODE.exec(a) ?? [];
	const [, two = "", twoB = ""] = EPISODE.exec(b) ?? [];
	return Number(one) - Number(two) || (oneB < twoB ? -1 : 1);
};

/** The maps that have subtitles. */
export const subtitleMaps = (): string[] =>
	readdirSync(SUBTITLES)
		.filter((file) => EPISODE.test(file))
		.sort(byEpisode)
		.map((file) => file.replace(".cfg", ""));

/** What the JSON file of a map must hold: its lines. */
export function subtitleFile(map: string): string {
	const text = readFileSync(join(SUBTITLES, `${map}.cfg`), "utf8");
	return `${JSON.stringify(subtitleLines(text), null, 2)}\n`;
}

if (import.meta.main) {
	for (const id of Object.keys(BASES) as BaseId[]) {
		writeFileSync(basePath(id), baseFile(id));
	}
	for (const map of subtitleMaps()) {
		writeFileSync(subtitlePath(map), subtitleFile(map));
	}
	// After the lists: the docs page is made from them.
	const { writeDocsPage } = await import("./balance-docs");
	writeDocsPage();
}
