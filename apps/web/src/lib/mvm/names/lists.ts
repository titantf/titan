// The long lists of names behind the Mission Maker's pickers (#1618), made by
// tools/tf-assets/mvm_names.py from TF2's files and the missions of this repo.
// Each comes with its own small download, once, when a picker first needs it.

import { hudIconFace } from "../hud-icons";
import { STOCK_BASES } from "../mission";
import { ROBOT_FILES, type RobotFile } from "../presets/catalog";
import { loadRobotFile } from "../presets/load";
import { fileRobots } from "../presets/pieces";
import { CLASS_IDS, READY_ROBOTS } from "../robots";
import { listedMap, type NameEntry, plainName, readLine } from "./entry";
import { RAFMOD_CLASSES } from "./rafmod-classes";

/** What a list depends on of the mission. */
export interface NamePlace {
	bases: readonly string[];
	map: string;
}

type Lines = Readonly<Record<string, string>>;
type Load = (place: NamePlace) => Promise<NameEntry[]>;

const ICON_SOURCES = [
	["tf2", "In TF2"],
	["packs", "On titan.tf's servers"],
	["map", "Only with some maps"],
] as const;

async function icons(): Promise<NameEntry[]> {
	const lists = (await import("./icons.json")).default;
	return ICON_SOURCES.flatMap(([source, means]) =>
		readLine(lists[source]).map((entry) => ({
			...entry,
			face: hudIconFace(entry.name),
			group: "look",
			means,
		}))
	);
}

/** The names a map has, with the map's name when it is another version. */
function ofMap(lists: Lines, { map }: NamePlace, group: string): NameEntry[] {
	const found = listedMap(map, Object.keys(lists));
	const means =
		found === map.trim().toLowerCase() ? "On this map" : `On ${found}`;
	return found
		? readLine(lists[found]).map((entry) => ({ ...entry, group, means }))
		: [];
}

const spawnPoints: Load = async (place) =>
	ofMap(
		(await import("@hype/contracts/mvm/map-spawns")).MAP_SPAWNS,
		place,
		"spawn"
	);

const mapObjects = async () => (await import("./map-objects.json")).default;

const tankPaths: Load = async (place) =>
	ofMap((await mapObjects()).paths, place, "tank");

/** Names the game gives an object of its own, whatever the map calls it. */
const SPECIAL_NAMES: readonly NameEntry[] = [
	{
		group: "players",
		label: "Who set it off",
		means: "The player or robot that started this",
		name: "!activator",
	},
	{
		group: "logic",
		label: "The object itself",
		means: "The map object this is written on",
		name: "!self",
	},
];

const objects: Load = async (place) => {
	const { paths, relays } = await mapObjects();
	return [
		...ofMap(relays, place, "logic"),
		...ofMap(paths, place, "tank"),
		...SPECIAL_NAMES,
	];
};

async function classLines(): Promise<[Lines, Lines]> {
	const [inputs, outputs] = await Promise.all([
		import("./entity-inputs.json"),
		import("./entity-outputs.json"),
	]);
	return [inputs.default, outputs.default];
}

const EVERY = "*";
const isRafmod = (name: string) => name.startsWith("$");

async function objectClasses(): Promise<NameEntry[]> {
	const line = (await classLines())
		.flatMap((lines) => Object.keys(lines))
		.join(" ");
	const seen = new Map(readLine(line).map((entry) => [entry.name, entry]));
	seen.delete(EVERY);
	return [
		...[...seen.values()].map((entry) => ({ ...entry, group: "map" })),
		...RAFMOD_CLASSES,
	];
}

const SHOWN_CLASSES = 3;

function takers(classes: readonly string[]): string {
	if (classes.includes(EVERY)) {
		return "For every map object";
	}
	const more = classes.length - SHOWN_CLASSES;
	const shown = classes.slice(0, SHOWN_CLASSES).join(", ");
	return `For ${shown}${more > 0 ? ` and ${more} more` : ""}`;
}

async function orders(): Promise<NameEntry[]> {
	const [inputs] = await classLines();
	const found = new Map<string, { classes: string[]; entry: NameEntry }>();
	for (const [key, line] of Object.entries(inputs)) {
		const [owner] = readLine(key);
		for (const entry of readLine(line)) {
			const id = entry.name.toLowerCase();
			const at = found.get(id) ?? {
				classes: [],
				entry: { ...entry, group: "script", rafmod: isRafmod(entry.name) },
			};
			at.classes.push(owner?.name ?? "");
			found.set(id, at);
		}
	}
	return [...found.values()].map(({ classes, entry }) => ({
		...entry,
		classes,
		means: takers(classes),
	}));
}

async function models(): Promise<NameEntry[]> {
	const lists: Lines = (await import("./models.json")).default;
	return Object.entries(lists).flatMap(([folder, line]) =>
		readLine(line).map((entry) => ({
			...entry,
			group: "look",
			name: `${folder}/${entry.name}`,
		}))
	);
}

/** What the sounds of a folder or a script are, by its first word. */
const SOUND_WORDS: Readonly<Record<string, string>> = {
	ambience: "Background",
	ambient: "Background",
	game: "Game",
	hl: "Half-Life",
	mvm: "Mann vs. Machine",
	ui: "Menu",
	vo: "Voice line",
	weapons: "Weapon",
};
const FIRST_WORD = /^[a-z]+/i;

function soundWord(place: string): string {
	const [word = place] = FIRST_WORD.exec(place) ?? [];
	return SOUND_WORDS[word] ?? plainName(word);
}

async function sounds(): Promise<NameEntry[]> {
	const lists: Readonly<Record<"files" | "scripts", Lines>> = (
		await import("./sounds.json")
	).default;
	const named = Object.entries(lists.scripts).flatMap(([script, line]) =>
		readLine(line).map((entry) => ({
			...entry,
			group: "sound",
			means: `${soundWord(script)}, a sound TF2 has a name for`,
		}))
	);
	const files = Object.entries(lists.files).flatMap(([folder, line]) =>
		readLine(line).map((entry) => ({
			...entry,
			group: "sound",
			means: `${soundWord(folder)}, a sound file`,
			name: folder ? `${folder}/${entry.name}` : entry.name,
		}))
	);
	return [...named, ...files];
}

async function particles(): Promise<NameEntry[]> {
	const lists: Lines = (await import("./particles.json")).default;
	return Object.entries(lists).flatMap(([file, line]) =>
		readLine(line).map((entry) => ({
			...entry,
			group: "look",
			means: `In TF2's ${plainName(file).toLowerCase()} effects`,
		}))
	);
}

const wordList =
	(list: "tags" | "weapons", group: string): Load =>
	async () =>
		readLine((await import("./words.json")).default[list]).map((entry) => ({
			...entry,
			group,
		}));

const POP = /\.pop$/i;

/** The robot files of the game that the mission reads, TF2's own always. */
const robotFiles = (bases: readonly string[]): RobotFile[] => {
	const named = new Set(
		[...STOCK_BASES, ...bases].map((base) =>
			base.trim().toLowerCase().replace(POP, "")
		)
	);
	return ROBOT_FILES.map(({ file }) => file).filter((file) => named.has(file));
};

const robotsOf = async (file: RobotFile): Promise<NameEntry[]> => {
	const { templates } = await loadRobotFile(file);
	return fileRobots(templates).map(({ face, key }) => ({
		face,
		group: "template",
		label: face.label,
		means: `From ${file}.pop`,
		name: key,
	}));
};

/** TF2's robots by name, for when its files cannot be read. */
const readyRobots = (): NameEntry[] =>
	READY_ROBOTS.map(({ botClass, giant, icon, label, template }) => ({
		face: { giant, icon, look: CLASS_IDS[botClass] },
		group: "template",
		label,
		means: "From TF2's robot files",
		name: template,
	}));

const templates: Load = async ({ bases }) => {
	try {
		return (await Promise.all(robotFiles(bases).map(robotsOf))).flat();
	} catch {
		return readyRobots();
	}
};

const LISTS = {
	entity: objects,
	entityClass: objectClasses,
	icon: icons,
	input: orders,
	model: models,
	particle: particles,
	path: tankPaths,
	sound: sounds,
	spawnpoint: spawnPoints,
	tag: wordList("tags", "map"),
	template: templates,
	weaponClass: wordList("weapons", "weapons"),
} as const satisfies Record<string, Load>;

export type ListKind = keyof typeof LISTS;

export const hasList = (kind: string): kind is ListKind => kind in LISTS;

/** Everything a kind of name can be, as far as the lists know. */
export const loadNames = (
	kind: ListKind,
	place: NamePlace
): Promise<NameEntry[]> => LISTS[kind](place);
