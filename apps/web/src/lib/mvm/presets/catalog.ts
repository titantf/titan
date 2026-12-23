// Valve's own MvM missions as presets (#1436). The list below holds what a
// picker shows of each; the missions are files of the game, so they are not in
// the repository and ./load fetches the picked one. tools/tf-assets writes
// both: mvm_presets.py the files, mvm-index.ts the list.

import type { STOCK_MVM_MAPS } from "../mission";
import type { RobotFace } from "../robots";
import missions from "./missions.json";

export type StockMap = (typeof STOCK_MVM_MAPS)[number];

export const DIFFICULTIES = [
	"normal",
	"intermediate",
	"advanced",
	"expert",
	"haunted",
] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** The game's own words, "Nightmare" for what its files call haunted. */
export const DIFFICULTY_NAMES: Readonly<Record<Difficulty, string>> = {
	advanced: "Advanced",
	expert: "Expert",
	haunted: "Nightmare",
	intermediate: "Intermediate",
	normal: "Normal",
};

export const MAP_NAMES: Readonly<Record<StockMap, string>> = {
	mvm_bigrock: "BigRock",
	mvm_coaltown: "Coal Town",
	mvm_decoy: "Decoy",
	mvm_ghost_town: "Ghost Town",
	mvm_mannhattan: "Mannhattan",
	mvm_mannworks: "Mannworks",
	mvm_rottenburg: "Rottenburg",
};

export interface PresetMission {
	/** Null for a mission the game's own list leaves out. */
	difficulty: Difficulty | null;
	/** The kinds of robot it sends: "scout giant-heavy tank". */
	faces: string;
	/** The game's file name without .pop. */
	file: string;
	map: StockMap;
	/** Of the game's .pop file, to notice when an update changes it. */
	sha256: string;
	/** The game's name for it; null when the game gives it none. */
	title: string | null;
	waves: number;
}

export const PRESET_MISSIONS = missions as readonly PresetMission[];

/** TF2's own robots, in the files its missions name with #base. */
export const ROBOT_FILES = [
	{ file: "robot_standard", title: "Robots" },
	{ file: "robot_giant", title: "Giants" },
	{ file: "robot_gatebot", title: "Gate robots" },
] as const;
export type RobotFile = (typeof ROBOT_FILES)[number]["file"];

export const presetTitle = ({ file, title }: PresetMission): string =>
	title ?? file;

type Face = Pick<RobotFace, "giant" | "look">;

const GIANT = "giant-";

export const faceWord = ({ giant, look }: Face): string =>
	`${giant ? GIANT : ""}${look}`;

/** The pictures of a mission's robots, one of each kind. */
export function presetFaces({ faces }: PresetMission): Face[] {
	return faces.split(" ").map((word) => {
		const giant = word.startsWith(GIANT);
		return {
			giant,
			look: (giant ? word.slice(GIANT.length) : word) as RobotFace["look"],
		};
	});
}

export interface PresetQuery {
	difficulty: Difficulty | "all";
	map: StockMap | "all";
	search: string;
}

export const ALL_PRESETS: PresetQuery = {
	difficulty: "all",
	map: "all",
	search: "",
};

/** The missions that match, by map, in the order of the game's list. */
export function presetGroups({
	difficulty,
	map,
	search,
}: PresetQuery): { map: StockMap; missions: PresetMission[] }[] {
	const words = search.toLowerCase().split(" ").filter(Boolean);
	const groups = new Map<StockMap, PresetMission[]>();
	for (const mission of PRESET_MISSIONS) {
		const text = [
			mission.file,
			mission.title,
			MAP_NAMES[mission.map],
			mission.difficulty && DIFFICULTY_NAMES[mission.difficulty],
		]
			.join(" ")
			.toLowerCase();
		if (
			(difficulty === "all" || mission.difficulty === difficulty) &&
			(map === "all" || mission.map === map) &&
			words.every((word) => text.includes(word))
		) {
			groups.set(mission.map, [...(groups.get(mission.map) ?? []), mission]);
		}
	}
	return [...groups].map(([name, list]) => ({ map: name, missions: list }));
}
