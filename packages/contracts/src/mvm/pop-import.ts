// A .pop file read into a Mission Maker document (#919). Every key the editor
// has a field for lands in it; anything else (rafmod's keys, outputs, sounds,
// Squad and RandomChoice spawners) is kept as written, so exporting gives the
// same mission back. `#base` files are named, not fetched: their templates
// stay where they are.

import { childText, isKey, type KvNode, parseKv } from "./keyvalues";
import {
	BEHAVIORS,
	BOT_ATTRIBUTES,
	BOT_CLASSES,
	type Bot,
	type Mission,
	type MissionEntry,
	newBot,
	newId,
	newTank,
	OBJECTIVES,
	SKILLS,
	type Spawner,
	STOCK_MVM_MAPS,
	type Tank,
	type Wave,
	type WaveSpawn,
	WEAPON_RESTRICTIONS,
} from "./mission";
import { usesNonStockKeys } from "./mission-checks";

export type ImportResult =
	| { error: string; ok: false }
	| { mission: Mission; ok: true };

/** Takes a node into the document, or answers false to keep it as written. */
type Reader<T> = (target: T, node: KvNode) => boolean;

const RAFMOD_MARK = /needs rafmod/i;
const POP_SUFFIX = /\.pop$/i;

const text = (node: KvNode): string | null =>
	typeof node.value === "string" ? node.value : null;

const children = (node: KvNode): KvNode[] | null =>
	Array.isArray(node.value) ? node.value : null;

/** A value of `list` matched in any case, written as the list writes it. */
function oneOf<T extends string>(list: readonly T[], value: string): T | null {
	const lower = value.trim().toLowerCase();
	return list.find((entry) => entry.toLowerCase() === lower) ?? null;
}

/** A class by its name in any case; Valve writes the Heavy both ways. */
const classNamed = (value: string) =>
	value.trim().toLowerCase() === "heavy"
		? "Heavyweapons"
		: oneOf(BOT_CLASSES, value);

const isOn = (value: string) =>
	!["", "0", "no", "false"].includes(value.trim().toLowerCase());

/** The keys of `T` that hold text. */
type TextKey<T> = {
	[K in keyof T]: T[K] extends string ? K : never;
}[keyof T];

/** Readers that set one text field of `T`: any text, or one of a list. */
function fields<T extends object>() {
	const set =
		(key: TextKey<T>, pick: (value: string) => string | null): Reader<T> =>
		(target, node) => {
			const value = pick(text(node) ?? "");
			if (value === null || text(node) === null) {
				return false;
			}
			Object.assign(target, { [key]: value });
			return true;
		};
	return {
		list: (key: TextKey<T>, list: readonly string[]) =>
			set(key, (value) => oneOf(list, value)),
		picked: set,
		text: (key: TextKey<T>) => set(key, (value) => value),
	};
}

const botField = fields<Bot>();
const tankField = fields<Tank>();
const spawnField = fields<WaveSpawn>();
const waveField = fields<Wave>();
const entryField = fields<MissionEntry>();
const missionField = fields<Mission>();

/** Name/value rows from a block of plain pairs; null when it holds a block. */
function rows(nodes: readonly KvNode[]) {
	const out: { id: string; name: string; value: string }[] = [];
	for (const node of nodes) {
		const value = text(node);
		if (value === null) {
			return null;
		}
		out.push({ id: newId(), name: node.key, value });
	}
	return out;
}

/** Runs each node through its reader; the rest goes to `extra`. */
function readInto<T extends { extra: KvNode[] }>(
	target: T,
	nodes: readonly KvNode[],
	readers: Readonly<Record<string, Reader<T>>>
): T {
	for (const node of nodes) {
		// Own keys only: a key named __proto__ would find an object.
		const key = node.key.toLowerCase();
		const reader = Object.hasOwn(readers, key) ? readers[key] : undefined;
		if (!reader?.(target, node)) {
			target.extra.push(node);
		}
	}
	return target;
}

const BOT_READERS: Record<string, Reader<Bot>> = {
	attributes: (bot, node) => {
		const value = oneOf(BOT_ATTRIBUTES, text(node) ?? "");
		if (value === null || bot.attributes.includes(value)) {
			return false;
		}
		bot.attributes.push(value);
		return true;
	},
	behaviormodifiers: botField.list("behavior", BEHAVIORS),
	characterattributes: (bot, node) => {
		const nodes = children(node);
		const read = nodes ? rows(nodes) : null;
		if (!read) {
			return false;
		}
		bot.characterAttributes.push(...read);
		return true;
	},
	class: botField.picked("botClass", classNamed),
	classicon: botField.text("classIcon"),
	health: botField.text("health"),
	item: (bot, node) => {
		const value = text(node);
		if (value === null) {
			return false;
		}
		bot.items.push(value);
		return true;
	},
	itemattributes: (bot, node) => {
		const nodes = children(node) ?? [];
		const item = childText(nodes, "ItemName");
		const read = rows(nodes.filter((child) => !isKey(child, "ItemName")));
		if (!(item && read)) {
			return false;
		}
		bot.itemAttributes.push({ attributes: read, id: newId(), item });
		return true;
	},
	name: botField.text("name"),
	scale: botField.text("scale"),
	skill: botField.list("skill", SKILLS),
	template: botField.text("template"),
	weaponrestrictions: botField.list("weaponRestrictions", WEAPON_RESTRICTIONS),
};

const TANK_READERS: Record<string, Reader<Tank>> = {
	health: tankField.text("health"),
	name: tankField.text("name"),
	skin: tankField.text("skin"),
	speed: tankField.text("speed"),
	startingpathtracknode: tankField.text("startNode"),
};

const RAW_SPAWNERS = new Set(["squad", "randomchoice", "mob", "sentrygun"]);

/** The spawner a node is, or null when it is not one. */
export function readSpawner(node: KvNode): Spawner | null {
	const nodes = children(node);
	const key = node.key.toLowerCase();
	if (nodes && key === "tfbot") {
		const bot: Bot = { ...newBot(), botClass: "", skill: "" };
		return readInto(bot, nodes, BOT_READERS);
	}
	if (nodes && key === "tank") {
		const tank: Tank = {
			...newTank(),
			health: "",
			name: "",
			speed: "",
			startNode: "",
		};
		return readInto(tank, nodes, TANK_READERS);
	}
	return nodes && RAW_SPAWNERS.has(key)
		? { id: newId(), kind: "raw", node }
		: null;
}

/** A reader for the one spawner of a WaveSpawn or Mission. */
function spawnerField<T extends { spawner: Spawner | null }>(): Reader<T> {
	return (target, node) => {
		if (target.spawner) {
			return false;
		}
		target.spawner = readSpawner(node);
		return target.spawner !== null;
	};
}

function whereField<T extends { where: string[] }>(): Reader<T> {
	return (target, node) => {
		const value = text(node);
		if (value === null) {
			return false;
		}
		target.where.push(value);
		return true;
	};
}

function spawnerReaders<T extends { spawner: Spawner | null }>() {
	const read = spawnerField<T>();
	return {
		mob: read,
		randomchoice: read,
		sentrygun: read,
		squad: read,
		tank: read,
		tfbot: read,
	};
}

const WAVE_SPAWN_READERS: Record<string, Reader<WaveSpawn>> = {
	...spawnerReaders<WaveSpawn>(),
	maxactive: spawnField.text("maxActive"),
	name: spawnField.text("name"),
	spawncount: spawnField.text("spawnCount"),
	support: (spawn, node) => {
		const value = text(node) ?? "";
		if (value.trim().toLowerCase() === "limited") {
			spawn.support = "limited";
			return true;
		}
		if (!isOn(value)) {
			return false;
		}
		spawn.support = "unlimited";
		return true;
	},
	totalcount: spawnField.text("totalCount"),
	totalcurrency: spawnField.text("totalCurrency"),
	waitbeforestarting: spawnField.text("waitBeforeStarting"),
	waitbetweenspawns: spawnField.text("waitBetweenSpawns"),
	waitbetweenspawnsafterdeath: (spawn, node) => {
		const value = text(node);
		if (value === null || spawn.waitBetweenSpawns) {
			return false;
		}
		spawn.waitBetweenSpawns = value;
		spawn.afterDeath = true;
		return true;
	},
	waitforalldead: spawnField.text("waitForAllDead"),
	waitforallspawned: spawnField.text("waitForAllSpawned"),
	where: whereField<WaveSpawn>(),
};

function readWaveSpawn(nodes: readonly KvNode[]): WaveSpawn {
	const spawn: WaveSpawn = {
		afterDeath: false,
		extra: [],
		id: newId(),
		maxActive: "",
		name: "",
		spawnCount: "",
		spawner: null,
		support: "off",
		totalCount: "",
		totalCurrency: "",
		waitBeforeStarting: "",
		waitBetweenSpawns: "",
		waitForAllDead: "",
		waitForAllSpawned: "",
		where: [],
	};
	return readInto(spawn, nodes, WAVE_SPAWN_READERS);
}

/** Whether an output only triggers `target`, as Valve's missions write it. */
function isRelay(node: KvNode | undefined, target: string): boolean {
	const nodes = node ? children(node) : null;
	return (
		nodes?.length === 2 &&
		childText(nodes, "Target").toLowerCase() === target &&
		childText(nodes, "Action").toLowerCase() === "trigger"
	);
}

const WAVE_READERS: Record<string, Reader<Wave>> = {
	checkpoint: (wave, node) => {
		wave.checkpoint = isOn(text(node) ?? "");
		return wave.checkpoint;
	},
	waitwhendone: waveField.text("waitWhenDone"),
	wavespawn: (wave, node) => {
		const nodes = children(node);
		if (!nodes) {
			return false;
		}
		wave.spawns.push(readWaveSpawn(nodes));
		return true;
	},
};

function readWave(nodes: readonly KvNode[]): Wave {
	const start = nodes.find((node) => isKey(node, "StartWaveOutput"));
	const done = nodes.find((node) => isKey(node, "DoneOutput"));
	const relays =
		isRelay(start, "wave_start_relay") && isRelay(done, "wave_finished_relay");
	const wave: Wave = {
		checkpoint: false,
		extra: [],
		id: newId(),
		relays,
		spawns: [],
		waitWhenDone: "",
	};
	const rest = relays
		? nodes.filter((node) => node !== start && node !== done)
		: nodes;
	return readInto(wave, rest, WAVE_READERS);
}

const MISSION_READERS: Record<string, Reader<MissionEntry>> = {
	...spawnerReaders<MissionEntry>(),
	beginatwave: entryField.text("beginAtWave"),
	cooldowntime: entryField.text("cooldownTime"),
	desiredcount: entryField.text("desiredCount"),
	initialcooldown: entryField.text("initialCooldown"),
	objective: entryField.list("objective", OBJECTIVES),
	runforthismanywaves: entryField.text("runForWaves"),
	where: whereField<MissionEntry>(),
};

function readMissionEntry(nodes: readonly KvNode[]): MissionEntry | null {
	const objective = oneOf(OBJECTIVES, childText(nodes, "Objective"));
	if (!objective) {
		return null;
	}
	const entry: MissionEntry = {
		beginAtWave: "",
		cooldownTime: "",
		desiredCount: "",
		extra: [],
		id: newId(),
		initialCooldown: "",
		objective,
		runForWaves: "",
		spawner: null,
		where: [],
	};
	return readInto(entry, nodes, MISSION_READERS);
}

const SCHEDULE_READERS: Record<string, Reader<Mission>> = {
	advanced: (mission, node) => {
		mission.advanced = isOn(text(node) ?? "");
		return mission.advanced;
	},
	canbotsattackwhileinspawnroom: (mission, node) => {
		const value = text(node);
		mission.canBotsAttackInSpawn = value === null || isOn(value);
		return value !== null;
	},
	eventpopfile: (mission, node) => {
		mission.eventHalloween = text(node)?.toLowerCase() === "halloween";
		return mission.eventHalloween;
	},
	fixedrespawnwavetime: (mission, node) => {
		mission.fixedRespawnWaveTime = isOn(text(node) ?? "");
		return mission.fixedRespawnWaveTime;
	},
	mission: (mission, node) => {
		const entry = readMissionEntry(children(node) ?? []);
		if (entry) {
			mission.missions.push(entry);
		}
		return entry !== null;
	},
	respawnwavetime: missionField.text("respawnWaveTime"),
	startingcurrency: missionField.text("startingCurrency"),
	templates: (mission, node) => {
		const nodes = children(node);
		if (!nodes || mission.templates.length > 0) {
			return false;
		}
		mission.templates = nodes;
		return true;
	},
	wave: (mission, node) => {
		const nodes = children(node);
		if (!nodes) {
			return false;
		}
		mission.waves.push(readWave(nodes));
		return true;
	},
};

/** The map a file name starts with, when it is one of Valve's. */
function mapOf(fileName: string): string | null {
	const lower = fileName.toLowerCase();
	return STOCK_MVM_MAPS.find((map) => lower.startsWith(`${map}_`)) ?? null;
}

/** A mission name from a file name: `mvm_decoy_advanced1.pop` → `advanced1`. */
function nameOf(fileName: string, map: string | null): string {
	const base = fileName.replace(POP_SUFFIX, "");
	const name = map ? base.slice(map.length + 1) : base;
	return name || "Imported mission";
}

export interface ImportOptions {
	/** The uploaded file's name, for the map and the mission name. */
	fileName?: string;
	/** The map to use when the file name does not say. */
	map: string;
}

/** Reads a whole .pop file, or says why it cannot. */
export function importPop(
	source: string,
	options: ImportOptions
): ImportResult {
	const parsed = parseKv(source);
	if (!parsed.ok) {
		return parsed;
	}
	const { bases, nodes } = parsed.file;
	const schedule = nodes.find((node) => Array.isArray(node.value));
	const scheduleNodes = schedule ? children(schedule) : null;
	if (!scheduleNodes) {
		return { error: "There is no WaveSchedule block in this file", ok: false };
	}
	const fileName = options.fileName ?? "";
	const map = mapOf(fileName);
	const mission: Mission = {
		advanced: false,
		bases,
		canBotsAttackInSpawn: true,
		eventHalloween: false,
		extra: [],
		fixedRespawnWaveTime: false,
		map: map ?? options.map,
		missions: [],
		name: nameOf(fileName, map),
		needsRafmod: RAFMOD_MARK.test(source),
		respawnWaveTime: "",
		schema: 1,
		startingCurrency: "",
		templates: [],
		waves: [],
	};
	readInto(mission, scheduleNodes, SCHEDULE_READERS);
	// A mission with keys the stock game does not read was made for rafmod.
	mission.needsRafmod ||= usesNonStockKeys(mission);
	return { mission, ok: true };
}
