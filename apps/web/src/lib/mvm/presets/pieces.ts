// Taking a wave, a squad or a robot out of one of Valve's missions into
// another (#1436): the copy, and what it needs from the mission it comes
// from, which is the #base files and the templates its robots name.

import type { KvNode } from "../keyvalues";
import {
	type Mission,
	newWaveSpawn,
	type Spawner,
	type Wave,
	type WaveSpawn,
	withNewIds,
} from "../mission";
import { spawnerNodes } from "../pop-export";
import { readSpawner } from "../pop-import";
import { templateBot } from "../robot-picks";
import { faceOf, type RobotFace, robotLabel } from "../robots";
import { membersOf, type Single } from "../squad";
import type { RobotFile } from "./catalog";

/** What a piece can need from the mission it is taken out of. */
export type PieceSource = Pick<Mission, "bases" | "templates">;

/** The names every `Template` key in the blocks gives, in lower case. */
function namedTemplates(nodes: readonly KvNode[]): string[] {
	return nodes.flatMap(({ key, value }) => {
		if (Array.isArray(value)) {
			return namedTemplates(value);
		}
		return key.toLowerCase() === "template" ? [value.trim().toLowerCase()] : [];
	});
}

/** The source's own templates the blocks use, and those these use in turn. */
function usedTemplates(
	nodes: readonly KvNode[],
	{ templates }: PieceSource
): KvNode[] {
	const used = new Set<KvNode>();
	const queue = namedTemplates(nodes);
	for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
		const own = templates.find((node) => node.key.toLowerCase() === name);
		if (own && !used.has(own)) {
			used.add(own);
			queue.push(...namedTemplates([own]));
		}
	}
	return [...used];
}

const lower = (names: readonly string[]) =>
	new Set(names.map((name) => name.trim().toLowerCase()));

/**
 * The mission with everything these squads' robots are read from. A template
 * the mission has already stays as it is there.
 */
function withSource(
	mission: Mission,
	source: PieceSource,
	spawns: readonly WaveSpawn[]
): Mission {
	const nodes = spawns.flatMap(({ spawner }) => spawnerNodes(spawner));
	const bases = lower(mission.bases);
	const own = lower(mission.templates.map((node) => node.key));
	return {
		...mission,
		bases: [
			...mission.bases,
			...source.bases.filter((base) => !bases.has(base.trim().toLowerCase())),
		],
		templates: [
			...mission.templates,
			...usedTemplates(nodes, source).filter(
				(node) => !own.has(node.key.toLowerCase())
			),
		],
	};
}

/** The mission with a copy of the wave as its last one, and the copy's id. */
export function addWave(
	mission: Mission,
	source: PieceSource,
	wave: Wave
): { id: string; mission: Mission } {
	const copy = withNewIds(wave);
	const ready = withSource(mission, source, copy.spawns);
	return {
		id: copy.id,
		mission: { ...ready, waves: [...ready.waves, copy] },
	};
}

/**
 * The mission with a copy of the squad at the end of a wave, and the copy's
 * id. A squad of the old wave that it waited for does not come along, so
 * neither does that wait.
 */
export function addSquad(
	mission: Mission,
	source: PieceSource,
	spawn: WaveSpawn,
	waveId: string
): { id: string; mission: Mission } {
	const copy = withNewIds(spawn);
	const ready = withSource(mission, source, [copy]);
	const waves = ready.waves.map((wave) => {
		if (wave.id !== waveId) {
			return wave;
		}
		const names = lower(wave.spawns.map(({ name }) => name));
		const kept = (name: string) =>
			names.has(name.trim().toLowerCase()) ? name : "";
		const added: WaveSpawn = {
			...copy,
			waitForAllDead: kept(copy.waitForAllDead),
			waitForAllSpawned: kept(copy.waitForAllSpawned),
		};
		return { ...wave, spawns: [...wave.spawns, added] };
	});
	return { id: copy.id, mission: { ...ready, waves } };
}

/** A squad of the picked robot; a tank comes alone and on its own path. */
export const squadOf = (spawner: Single): WaveSpawn =>
	spawner.kind === "tank"
		? {
				...newWaveSpawn(),
				maxActive: "1",
				spawnCount: "1",
				spawner,
				totalCount: "1",
				where: [],
			}
		: { ...newWaveSpawn(), spawner };

export interface PresetRobot {
	face: RobotFace;
	key: string;
	robot: Single;
}

/** The robots of one of the game's robot files, each named by its template. */
export function fileRobots(templates: readonly KvNode[]): PresetRobot[] {
	return templates.flatMap((node) => {
		const set = readSpawner({ key: "TFBot", value: node.value });
		if (set?.kind !== "bot") {
			return [];
		}
		const label = robotLabel(templateBot(node.key));
		const face = faceOf({ ...set, template: node.key }, templates);
		return [
			{ face: { ...face, label }, key: node.key, robot: templateBot(node.key) },
		];
	});
}

/** What a robot file gives the mission it is used in. */
export const fileSource = (file: RobotFile): PieceSource => ({
	bases: [`${file}.pop`],
	templates: [],
});

function singlesOf(spawner: Spawner | null): Single[] {
	if (!spawner) {
		return [];
	}
	if (spawner.kind !== "raw") {
		return [spawner];
	}
	const nested = Array.isArray(spawner.node.value) ? spawner.node.value : [];
	return [
		...membersOf(spawner).map(({ robot }) => robot),
		...nested.flatMap((node) => {
			const inner = readSpawner(node);
			return inner?.kind === "raw" ? singlesOf(inner) : [];
		}),
	];
}

const botsFirst = (a: Single, b: Single) =>
	Number(a.kind === "tank") - Number(b.kind === "tank");

/** Every different robot and tank a mission sends, once each. */
export function missionRobots(mission: Mission): PresetRobot[] {
	const found = new Map<string, PresetRobot>();
	const spawners = [
		...mission.waves.flatMap((wave) => wave.spawns),
		...mission.missions,
	].map(({ spawner }) => spawner);
	for (const robot of spawners.flatMap(singlesOf).sort(botsFirst)) {
		const key = JSON.stringify(spawnerNodes(robot));
		if (!found.has(key)) {
			found.set(key, { face: faceOf(robot, mission.templates), key, robot });
		}
	}
	return [...found.values()];
}
