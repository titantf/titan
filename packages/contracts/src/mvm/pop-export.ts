// A Mission Maker document as a .pop file (#919): the `#base` lines, then one
// `WaveSchedule` block. Empty fields leave their key out; `extra` keys,
// rafmod's included, follow the editor's own keys of the same block.

import { block, type KvNode, kvWord, pair, writeKv } from "./keyvalues";
import type {
	AttributeRow,
	Bot,
	Mission,
	MissionEntry,
	Spawner,
	Tank,
	Wave,
	WaveSpawn,
} from "./mission";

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
		.map((row) => pair(row.name.trim(), row.value.trim()));
}

function botNodes(bot: Bot): KvNode[] {
	const characterRows = attributeRows(bot.characterAttributes);
	return [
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
				block("ItemAttributes", [
					pair("ItemName", entry.item.trim()),
					...attributeRows(entry.attributes),
				])
			),
		...(characterRows.length > 0
			? [block("CharacterAttributes", characterRows)]
			: []),
		...bot.extra,
	];
}

function tankNodes(tank: Tank): KvNode[] {
	return [
		...optional("Health", tank.health),
		...optional("Speed", tank.speed),
		...optional("Name", tank.name),
		...optional("Skin", tank.skin),
		...optional("StartingPathTrackNode", tank.startNode),
		...tank.extra,
	];
}

/** The block of a spawner; none for nothing to spawn. */
export function spawnerNodes(spawner: Spawner | null): KvNode[] {
	if (!spawner) {
		return [];
	}
	if (spawner.kind === "raw") {
		return [spawner.node];
	}
	if (spawner.kind === "tank") {
		return [block("Tank", tankNodes(spawner))];
	}
	return [block("TFBot", botNodes(spawner))];
}

const SUPPORT_VALUE = { limited: "Limited", off: "", unlimited: "1" } as const;

function waveSpawnNodes(spawn: WaveSpawn): KvNode[] {
	return [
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
		...spawn.extra,
		...spawnerNodes(spawn.spawner),
	];
}

const relay = (key: string, target: string): KvNode =>
	block(key, [pair("Target", target), pair("Action", "Trigger")]);

function waveNodes(wave: Wave): KvNode[] {
	return [
		...(wave.relays
			? [
					relay("StartWaveOutput", "wave_start_relay"),
					relay("DoneOutput", "wave_finished_relay"),
				]
			: []),
		...optional("WaitWhenDone", wave.waitWhenDone),
		...flag("Checkpoint", wave.checkpoint),
		...wave.extra,
		...wave.spawns.map((spawn) => block("WaveSpawn", waveSpawnNodes(spawn))),
	];
}

function missionEntryNodes(entry: MissionEntry): KvNode[] {
	return [
		pair("Objective", entry.objective),
		...optional("InitialCooldown", entry.initialCooldown),
		...entry.where.filter((where) => where.trim()).map((w) => pair("Where", w)),
		...optional("BeginAtWave", entry.beginAtWave),
		...optional("RunForThisManyWaves", entry.runForWaves),
		...optional("CooldownTime", entry.cooldownTime),
		...optional("DesiredCount", entry.desiredCount),
		...entry.extra,
		...spawnerNodes(entry.spawner),
	];
}

/** The `WaveSchedule` block's children. */
export function scheduleNodes(mission: Mission): KvNode[] {
	return [
		...optional("StartingCurrency", mission.startingCurrency),
		...optional("RespawnWaveTime", mission.respawnWaveTime),
		...flag("FixedRespawnWaveTime", mission.fixedRespawnWaveTime),
		...(mission.canBotsAttackInSpawn
			? []
			: [pair("CanBotsAttackWhileInSpawnRoom", "no")]),
		...flag("Advanced", mission.advanced, "1"),
		...(mission.eventHalloween ? [pair("EventPopfile", "Halloween")] : []),
		...mission.extra,
		...(mission.templates.length > 0
			? [block("Templates", mission.templates)]
			: []),
		...mission.missions.map((entry) =>
			block("Mission", missionEntryNodes(entry))
		),
		...mission.waves.map((wave) => block("Wave", waveNodes(wave))),
	];
}

/** The whole .pop file. */
export function exportPop(mission: Mission): string {
	const bases = mission.bases
		.filter((base) => base.trim())
		.map((base) => `#base ${kvWord(base.trim())}`);
	const head = [mission.needsRafmod ? RAFMOD_NOTE : MADE_WITH, ...bases];
	const body = writeKv([block("WaveSchedule", scheduleNodes(mission))]);
	return `${head.join("\n")}\n\n${body}\n`;
}
