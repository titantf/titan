// The folder tools/tf-assets/mvm_presets.py writes, read back on a computer
// that has it (#1436): for the tool that makes ./missions.json and for the
// test that opens every mission. The site itself never imports this.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { Mission } from "../mission";
import { facesOf } from "../squad";
import {
	faceWord,
	type PresetMission,
	presetTitle,
	ROBOT_FILES,
} from "./catalog";
import { readPreset } from "./load";

const LIST = "missions.json";

interface PresetFile {
	mission: Mission;
	/** The game's file as it is. */
	pop: string;
}

type Listed = Omit<PresetMission, "faces" | "sha256" | "waves">;

export function readPresetFolder(folder: string) {
	const json = (name: string) =>
		JSON.parse(readFileSync(join(folder, name), "utf8"));
	const open = (file: string, map: string, name: string): PresetFile => {
		const { pop } = json(`${file}.json`) as { pop: string };
		return { mission: readPreset(pop, { map, name }), pop };
	};
	const robots = ROBOT_FILES.map(({ file }) => open(file, "", file));
	const templates = robots.flatMap(({ mission }) => mission.templates);
	const listed = json(LIST) as Listed[];
	const files = listed.map((entry) =>
		open(entry.file, entry.map, presetTitle(entry as PresetMission))
	);
	const entries = files.map(({ mission, pop }, i): PresetMission => {
		const sent = [
			...mission.waves.flatMap((wave) => wave.spawns),
			...mission.missions,
		].flatMap(({ spawner }) =>
			facesOf(spawner, [...mission.templates, ...templates]).map(faceWord)
		);
		return {
			...(listed[i] as Listed),
			faces: [...new Set(sent)].join(" "),
			sha256: createHash("sha256").update(pop).digest("hex"),
			waves: mission.waves.length,
		};
	});
	return {
		entries,
		files,
		names: readdirSync(folder)
			.filter((name) => name !== LIST)
			.map((name) => name.replace(".json", ""))
			.sort(),
		robots,
	};
}
