// A Mission Maker document as a .pop file (#919): the `#base` lines, then one
// `WaveSchedule` block. Empty fields leave their key out; `extra` keys,
// rafmod's included, follow the editor's own keys of the same block. The
// comments a file came with go back to their keys.

import { type KvNode, kvWord, pair, writeComments, writeKv } from "./keyvalues";
import {
	type AttributeRow,
	type Bot,
	type Mission,
	type MissionEntry,
	relay,
	type Spawner,
	type Tank,
	type Wave,
	type WaveSpawn,
} from "./mission";
import { blockWithNotes, withoutNotes } from "./pop-notes";

/** The first line of a mission that needs the sigsegv-mvm extension. */
export const RAFMOD_NOTE =
	"// Needs rafmod (sigsegv-mvm 20250703 or newer). Made with titan.tf Mission Maker.";
const MADE_WITH = "// Made with titan.tf Mission Maker.";

/** `key value` when the value is not blank. */
function optional(key: string, value: string): KvNode[] {
	const text = value.trim();
	return text ? [pair(key, text)] : [];
}

/** A key that is on, in the word Valve's missions use for it. */
const flag = (key: string, on: boolean, word = "Yes"): KvNode[] =>
	on ? [pair(key, word)] : [];

function attributeRows(rows: readonly AttributeRow[]): KvNode[] {
	return rows
		.filter((row) => row.name.trim())
		.map(({ name, note, value }) => ({
			...pair(name.trim(), value.trim()),
			...(note ? { note } : {}),
		}));
}

function botNode(bot: Bot): KvNode {
	const characterRows = attributeRows(bot.characterAttributes);
	const fields = [
		...optional("Template", bot.template),
		...optional("Class", bot.botClass),
		...optional("Name", bot.name),
		...optional("ClassIcon", bot.classIcon),
		...optional("Skill", bot.skill),
		...optional("Health", bot.health),
		...optional("Scale", bot.scale),
		...optional("WeaponRestrictions", bot.weaponRestrictions),
		...optional("BehaviorModifiers", bot.behavior),
		...bot.attributes.map((name) => pair("Attributes", name)),
		...bot.items
			.filter((item) => item.trim())
			.map((item) => pair("Item", item)),
		...bot.itemAttributes
			.filter((entry) => entry.item.trim())
			.map((entry) =>
				blockWithNotes(
					"ItemAttributes",
					entry,
					[pair("ItemName", entry.item.trim())],
					attributeRows(entry.attributes)
				)
			),
		...(characterRows.length > 0
			? [{ key: "CharacterAttributes", value: characterRows }]
			: []),
	];
	return blockWithNotes("TFBot", bot, fields, bot.extra);
}

function tankNode(tank: Tank): KvNode {
	const fields = [
		...optional("Health", tank.health),
		...optional("Speed", tank.speed),
		...optional("Name", tank.name),
		...optional("Skin", tank.skin),
		...optional("StartingPathTrackNode", tank.startNode),
	];
	return blockWithNotes("Tank", tank, fields, tank.extra);
}

/** The block of a spawner; none for nothing to spawn. */
export function spawnerNodes(spawner: Spawner | null): KvNode[] {
	if (!spawner) {
		return [];
	}
	if (spawner.kind === "raw") {
		return [spawner.node];
	}
	return [spawner.kind === "tank" ? tankNode(spawner) : botNode(spawner)];
}

const SUPPORT_VALUE = { limited: "Limited", off: "", unlimited: "1" } as const;

function waveSpawnNode(spawn: WaveSpawn): KvNode {
	const fields = [
		...optional("Name", spawn.name),
		...optional("WaitForAllSpawned", spawn.waitForAllSpawned),
		...optional("WaitForAllDead", spawn.waitForAllDead),
		...spawn.where.filter((where) => where.trim()).map((w) => pair("Where", w)),
		...optional("TotalCount", spawn.totalCount),
		...optional("MaxActive", spawn.maxActive),
		...optional("SpawnCount", spawn.spawnCount),
		...optional("WaitBeforeStarting", spawn.waitBeforeStarting),
		...optional(
			"WaitBetweenSpawns",
			spawn.afterDeath ? "" : spawn.waitBetweenSpawns
		),
		...optional(
			"WaitBetweenSpawnsAfterDeath",
			spawn.afterDeath ? spawn.waitBetweenSpawns : ""
		),
		...optional("TotalCurrency", spawn.totalCurrency),
		...optional("Support", SUPPORT_VALUE[spawn.support]),
	];
	return blockWithNotes("WaveSpawn", spawn, fields, [
		...spawn.extra,
		...spawnerNodes(spawn.spawner),
	]);
}

function waveNode(wave: Wave): KvNode {
	const fields = [
		...(wave.relays
			? [
					relay("StartWaveOutput", "wave_start_relay"),
					relay("DoneOutput", "wave_finished_relay"),
				]
			: []),
		...optional("WaitWhenDone", wave.waitWhenDone),
		...flag("Checkpoint", wave.checkpoint),
	];
	return blockWithNotes("Wave", wave, fields, [
		...wave.extra,
		...wave.spawns.map(waveSpawnNode),
	]);
}

function missionEntryNode(entry: MissionEntry): KvNode {
	const fields = [
		pair("Objective", entry.objective),
		...optional("InitialCooldown", entry.initialCooldown),
		...entry.where.filter((where) => where.trim()).map((w) => pair("Where", w)),
		...optional("BeginAtWave", entry.beginAtWave),
		...optional("RunForThisManyWaves", entry.runForWaves),
		...optional("CooldownTime", entry.cooldownTime),
		...optional("DesiredCount", entry.desiredCount),
	];
	return blockWithNotes("Mission", entry, fields, [
		...entry.extra,
		...spawnerNodes(entry.spawner),
	]);
}

function scheduleNode(mission: Mission): KvNode {
	const fields = [
		...optional("StartingCurrency", mission.startingCurrency),
		...optional("RespawnWaveTime", mission.respawnWaveTime),
		...flag("FixedRespawnWaveTime", mission.fixedRespawnWaveTime),
		...(mission.canBotsAttackInSpawn
			? []
			: [pair("CanBotsAttackWhileInSpawnRoom", "no")]),
		...flag("Advanced", mission.advanced, "1"),
		...(mission.eventHalloween ? [pair("EventPopfile", "Halloween")] : []),
		// Before a second Templates block in `extra`: the game reads the first.
		...(mission.templates.length > 0
			? [{ key: "Templates", value: mission.templates }]
			: []),
	];
	return blockWithNotes("WaveSchedule", mission, fields, [
		...mission.extra,
		...mission.missions.map(missionEntryNode),
		...mission.waves.map(waveNode),
	]);
}

const nameId = (name: string) => name.trim().toLowerCase();

/**
 * The squads of a wave, each after the ones it waits to be dead. TF2 looks at
 * them in this order and ends the wave when it finds nobody left, before a squad
 * further up has seen that its turn has come (#4962). Squads that wait for
 * each other stay as they are.
 */
function inWaitOrder(spawns: readonly WaveSpawn[]): WaveSpawn[] {
	const left = spawns.map((spawn) => ({
		awaits: nameId(spawn.waitForAllDead),
		name: nameId(spawn.name),
		spawn,
	}));
	const names = new Map<string, number>();
	for (const { name } of left) {
		names.set(name, (names.get(name) ?? 0) + 1);
	}
	const sorted: WaveSpawn[] = [];
	while (left.length > 0) {
		const ready = left.findIndex(
			({ awaits, name }) =>
				!awaits || (names.get(awaits) ?? 0) === (name === awaits ? 1 : 0)
		);
		for (const { name, spawn } of left.splice(Math.max(ready, 0), 1)) {
			names.set(name, (names.get(name) ?? 0) - 1);
			sorted.push(spawn);
		}
	}
	return sorted;
}

/** The mission with the squads of each wave in the order the game needs. */
const inGameOrder = (mission: Mission): Mission => ({
	...mission,
	waves: mission.waves.map((wave) => ({
		...wave,
		spawns: inWaitOrder(wave.spawns),
	})),
});

/** The `WaveSchedule` block's children. */
export function scheduleNodes(mission: Mission): KvNode[] {
	const { value } = scheduleNode(mission);
	return Array.isArray(value) ? value : [];
}

/**
 * The whole .pop file. Without `comments` it has none of its maker's: for a
 * copy that other people read.
 */
export function exportPop(mission: Mission, { comments = true } = {}): string {
	const ends = comments ? mission.fileNotes : undefined;
	const schedule = [scheduleNode(inGameOrder(mission))];
	const bases = mission.bases
		.filter((base) => base.trim())
		.map((base) => `#base ${kvWord(base.trim())}`);
	const top = [
		mission.needsRafmod ? RAFMOD_NOTE : MADE_WITH,
		...writeComments(ends?.head),
		...bases,
	];
	const body = [
		writeKv(comments ? schedule : withoutNotes(schedule)),
		...writeComments(ends?.tail),
	];
	return `${top.join("\n")}\n\n${body.join("\n")}\n`;
}
