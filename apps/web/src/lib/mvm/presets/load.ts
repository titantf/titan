// Fetches one of Valve's MvM files (#1436) from the asset host and reads it
// into a Mission Maker document. Every caller gets a copy to change: the file
// itself is never written.

import { type Mission, withNewIds } from "../mission";
import { importPop } from "../pop-import";
import { type PresetMission, presetTitle, type RobotFile } from "./catalog";

const FOLDER = "/assets/tf2/mvm";

/** A game file as a mission, under the name and map the game gives it. */
export function readPreset(
	pop: string,
	{ map, name }: { map: string; name: string }
): Mission {
	const read = importPop(pop, { map });
	if (!read.ok) {
		throw new Error(read.error);
	}
	return { ...read.mission, map, name };
}

async function fetchPop(file: string): Promise<string> {
	const answer = await fetch(`${FOLDER}/${file}.json`);
	if (!answer.ok) {
		throw new Error(`${file}: ${answer.status}`);
	}
	const { pop } = (await answer.json()) as { pop: string };
	return pop;
}

export async function loadPreset(preset: PresetMission): Promise<Mission> {
	const pop = await fetchPop(preset.file);
	return withNewIds(
		readPreset(pop, { map: preset.map, name: presetTitle(preset) })
	);
}

/** One of the game's robot files: its robots are the `templates`. */
export async function loadRobotFile(file: RobotFile): Promise<Mission> {
	return readPreset(await fetchPop(file), { map: "", name: file });
}
