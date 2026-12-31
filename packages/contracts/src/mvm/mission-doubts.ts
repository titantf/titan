// Doubts about a mission the game loads but does not play as it reads (#919):
// waits for squads that are not there, numbers that are none, support missions
// nobody sees and squads with a robot of no kind. They are warnings, but errors
// where the wave would never end or be over at once.
// ./mission-checks says where each one stands.

import type { CheckField, CheckFix } from "./check-fix";
import { childText, isKey, type KvNode } from "./keyvalues";
import type { Mission, MissionEntry, Tank, Wave, WaveSpawn } from "./mission";

export interface Doubt {
	detail: string;
	/** The setting it is about; without one it is about the whole block. */
	field?: CheckField;
	fix?: CheckFix;
	/** A warning when it is not said. */
	level?: "error";
}

const childrenOf = (node: KvNode): readonly KvNode[] =>
	typeof node.value === "string" ? [] : node.value;

const id = (name: string) => name.trim().toLowerCase();

/** What the game reads a number from; Valve writes "10s" once. */
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)s?$/;

/** The game takes the number a text starts with, else 0. */
function numberDoubts(
	fields: readonly (readonly [label: string, value: string])[],
	field?: CheckField
): Doubt[] {
	return fields.flatMap(([label, value]) => {
		const text = value.trim();
		if (text === "" || NUMBER.test(text)) {
			return [];
		}
		const read = Number.parseFloat(text);
		return [
			{
				detail: `${label} is “${text}”, which the game reads as ${Number.isFinite(read) ? read : 0}`,
				field,
			},
		];
	});
}

const WAITS = ["waitForAllSpawned", "waitForAllDead"] as const;

const waitsOf = (spawn: WaveSpawn): string[] =>
	WAITS.map((key) => id(spawn[key])).filter(Boolean);

/** Whether the squad waits, through others or not, for its own name. */
function waitsForItself(wave: Wave, spawn: WaveSpawn, first: string): boolean {
	const own = id(spawn.name);
	const seen = new Set<string>();
	const todo = [first];
	for (let name = todo.pop(); name !== undefined; name = todo.pop()) {
		if (name === own) {
			return true;
		}
		if (!seen.has(name)) {
			seen.add(name);
			for (const other of wave.spawns) {
				if (id(other.name) === name) {
					todo.push(...waitsOf(other));
				}
			}
		}
	}
	return false;
}

/** Rafmod can take a squad, its name too, from a template. */
const fromTemplate = ({ extra }: WaveSpawn) =>
	extra.some((node) => isKey(node, "Template"));

/** What is wrong with a wait for this name; null when it works. */
function waitProblem(
	wave: Wave,
	spawn: WaveSpawn,
	name: string
): Pick<Doubt, "detail" | "level"> | null {
	const own = id(spawn.name);
	// A wave is over without its support squads, never without another one.
	const level = spawn.support === "off" ? "error" : undefined;
	if (id(name) === own) {
		return {
			detail: `waits for its own name, “${name}”, so it never comes`,
			level,
		};
	}
	const awaited = wave.spawns.filter((other) => id(other.name) === id(name));
	if (awaited.length === 0) {
		return wave.spawns.some(fromTemplate)
			? null
			: {
					detail: `waits for “${name}”, but no squad of this wave has that name, so it does not wait`,
				};
	}
	if (own && waitsForItself(wave, spawn, id(name))) {
		return {
			detail: `waits for “${name}”, which waits for this one, so neither comes`,
			level,
		};
	}
	// It goes on until the others are done, this one too (#4960).
	return awaited.some(({ support }) => support === "unlimited")
		? {
				detail: `waits for “${name}”, a support squad that never runs out, so it never comes`,
				level,
			}
		: null;
}

function waitDoubts(wave: Wave, spawn: WaveSpawn): Doubt[] {
	return WAITS.flatMap((key): Doubt[] => {
		const name = spawn[key].trim();
		const problem = name ? waitProblem(wave, spawn, name) : null;
		const patch: Partial<Record<typeof key, string>> = { [key]: "" };
		return problem
			? [
					{
						...problem,
						field: "waits",
						fix: { label: "Don't wait", on: "squad", patch },
					},
				]
			: [];
	});
}

const GROUPS = ["Squad", "RandomChoice", "Mob"] as const;

/** Every robot in a squad, a random pick or a mob, however deep. */
const robotsIn = (node: KvNode): KvNode[] =>
	childrenOf(node).flatMap((child) => {
		if (isKey(child, "TFBot")) {
			return [child];
		}
		return GROUPS.some((key) => isKey(child, key)) ? robotsIn(child) : [];
	});

/** The robots of a squad: the checks of a lone robot, for each of them. */
function groupDoubts(node: KvNode, mission: Mission): Doubt[] {
	const templates = new Set(mission.templates.map(({ key }) => id(key)));
	const details = robotsIn(node).flatMap((robot): string[] => {
		const nodes = childrenOf(robot);
		const template = childText(nodes, "Template").trim();
		if (!(template || childText(nodes, "Class").trim())) {
			return ["a robot in this group has no class and no template"];
		}
		const isKnown = mission.bases.length > 0 || templates.has(id(template));
		return template && !isKnown
			? [`template ${template} is not in this mission's templates`]
			: [];
	});
	return [...new Set(details)].map((detail) => ({
		detail,
		field: "spawner",
	}));
}

const tankDoubts = (tank: Tank): Doubt[] =>
	numberDoubts(
		[
			["Health", tank.health],
			["Speed", tank.speed],
			["Look", tank.skin],
		],
		"spawner"
	);

const spawnerDoubts = (
	{ spawner }: Pick<WaveSpawn, "spawner">,
	mission: Mission
): Doubt[] => {
	if (spawner?.kind === "raw") {
		return groupDoubts(spawner.node, mission);
	}
	return spawner?.kind === "tank" ? tankDoubts(spawner) : [];
};

export const settingDoubts = (mission: Mission): Doubt[] =>
	numberDoubts([
		["Starting credits", mission.startingCurrency],
		["Respawn time", mission.respawnWaveTime],
	]);

/** `hasOther`: the wave sends something beside its squads, such as a boss. */
export function waveDoubts(wave: Wave, hasOther: boolean): Doubt[] {
	const doubts = numberDoubts([["Wait when done", wave.waitWhenDone]]);
	const { spawns } = wave;
	const isOnlySupport =
		spawns.length > 0 && spawns.every(({ support }) => support !== "off");
	if (isOnlySupport && !(hasOther || spawns.some(fromTemplate))) {
		doubts.push({
			detail: "has only support squads, so it is won at once",
			level: "error",
		});
	}
	return doubts;
}

export const squadDoubts = (
	wave: Wave,
	spawn: WaveSpawn,
	mission: Mission
): Doubt[] => [...waitDoubts(wave, spawn), ...spawnerDoubts(spawn, mission)];

/** Endless missions, which only Rafmod has, go on past the last wave. */
const isEndless = ({ extra }: Mission) =>
	extra.some((node) => isKey(node, "IsEndless") || isKey(node, "Endless"));

export function supportDoubts(entry: MissionEntry, mission: Mission): Doubt[] {
	const doubts = numberDoubts(
		[
			["From wave", entry.beginAtWave],
			["For this many waves", entry.runForWaves],
			["How many at once", entry.desiredCount],
			["First wait", entry.initialCooldown],
			["Wait before the next", entry.cooldownTime],
		],
		"turns"
	);
	// A blank Where, kept in `extra`, means the points without a name.
	const hasPoint =
		entry.where.some((name) => name.trim()) ||
		entry.extra.some((node) => isKey(node, "Where"));
	if (entry.spawner && !hasPoint) {
		doubts.push({
			detail: "has no spawn point, so nobody comes",
			field: "where",
		});
	}
	const first = Number.parseFloat(entry.beginAtWave);
	const last = mission.waves.length;
	if (last > 0 && first > last && !isEndless(mission)) {
		doubts.push({
			detail: `starts at wave ${first}, but the last wave is ${last}, so nobody comes`,
			field: "turns",
		});
	}
	return [...doubts, ...spawnerDoubts(entry, mission)];
}
