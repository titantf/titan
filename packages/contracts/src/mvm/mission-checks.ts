// Live checks and the credits summary of a Mission Maker document (#919).
// Errors stop a mission from working on the server; warnings point at what
// is likely a mistake. A key the stock game does not know is a warning
// unless the mission is marked as needing rafmod, whose keys it adds.

import type { KvNode } from "./keyvalues";
import type {
	Mission,
	MissionEntry,
	Spawner,
	Wave,
	WaveSpawn,
} from "./mission";

/** The wave, squad or support mission a check is about, by id. */
interface Place {
	entryId?: string;
	spawnId?: string;
	waveId?: string;
}

export interface Check extends Place {
	/** The message without the place, for the card it is shown on. */
	detail: string;
	level: "error" | "warning";
	/** The whole message, place first. */
	message: string;
}

/** Where a block sits: its ids and what the message calls it. */
interface Where extends Place {
	name: string;
}

function checkAt(
	{ name, ...place }: Where,
	level: Check["level"],
	detail: string
): Check {
	return { ...place, detail, level, message: `${name}: ${detail}` };
}

const missionError = (message: string): Check => ({
	detail: message,
	level: "error",
	message,
});

const waveWhere = (w: number, wave: Wave): Where => ({
	name: `Wave ${w + 1}`,
	waveId: wave.id,
});

const spawnWhere = (w: number, wave: Wave, spawn: WaveSpawn): Where => ({
	name: `Wave ${w + 1}, ${spawnLabel(wave, spawn)}`,
	spawnId: spawn.id,
	waveId: wave.id,
});

const entryWhere = (m: number, entry: MissionEntry): Where => ({
	entryId: entry.id,
	name: `Support mission ${m + 1}`,
});

const lowerSet = (keys: readonly string[]) =>
	new Set(keys.map((key) => key.toLowerCase()));

/** Keys the stock game reads in each kind of block, besides the editor's own. */
const STOCK_KEYS = {
	bot: lowerSet([
		"Template",
		"Class",
		"Name",
		"ClassIcon",
		"Skill",
		"Health",
		"Scale",
		"WeaponRestrictions",
		"BehaviorModifiers",
		"Attributes",
		"Item",
		"ItemAttributes",
		"CharacterAttributes",
		"MaxVisionRange",
		"AutoJumpMin",
		"AutoJumpMax",
		"Tag",
		"TeleportWhere",
		"EventChangeAttributes",
	]),
	mission: lowerSet([
		"Objective",
		"InitialCooldown",
		"Where",
		"BeginAtWave",
		"RunForThisManyWaves",
		"CooldownTime",
		"DesiredCount",
	]),
	schedule: lowerSet([
		"StartingCurrency",
		"RespawnWaveTime",
		"FixedRespawnWaveTime",
		"CanBotsAttackWhileInSpawnRoom",
		"AddSentryBusterWhenDamageDealtExceeds",
		"AddSentryBusterWhenKillCountExceeds",
		"Advanced",
		"IsEndless",
		"EventPopfile",
		"Templates",
		"Mission",
		"Wave",
		"RandomPlacement",
		"PeriodicSpawn",
	]),
	tank: lowerSet([
		"Health",
		"Speed",
		"Name",
		"Skin",
		"StartingPathTrackNode",
		"OnKilledOutput",
		"OnBombDroppedOutput",
	]),
	wave: lowerSet([
		"StartWaveOutput",
		"InitWaveOutput",
		"DoneOutput",
		"WaitWhenDone",
		"Checkpoint",
		"Sound",
		"Description",
		"WaveSpawn",
	]),
	waveSpawn: lowerSet([
		"Name",
		"Template",
		"WaitForAllSpawned",
		"WaitForAllDead",
		"Where",
		"TotalCount",
		"MaxActive",
		"SpawnCount",
		"WaitBeforeStarting",
		"WaitBetweenSpawns",
		"WaitBetweenSpawnsAfterDeath",
		"StartWaveWarningSound",
		"FirstSpawnWarningSound",
		"LastSpawnWarningSound",
		"DoneWarningSound",
		"StartWaveOutput",
		"FirstSpawnOutput",
		"LastSpawnOutput",
		"DoneOutput",
		"TotalCurrency",
		"Support",
		"RandomSpawn",
		"TFBot",
		"Tank",
		"Squad",
		"RandomChoice",
		"Mob",
		"SentryGun",
	]),
} as const;

type BlockKind = keyof typeof STOCK_KEYS;

/** Keys of `extra` the stock game does not read in a block of this kind. */
export function nonStockKeys(kind: BlockKind, extra: readonly KvNode[]) {
	return extra
		.map((node) => node.key)
		.filter((key) => !STOCK_KEYS[kind].has(key.toLowerCase()));
}

// The game reads a wait of "10s" as 10, as one of Valve's missions has it.
const NUMBER = /^-?\d+(?:\.\d+)?s?$/;
const isNumberOrBlank = (value: string) =>
	value.trim() === "" || NUMBER.test(value.trim());

/** Every `extra` list in the mission with the kind of block it sits in. */
function extras(
	mission: Mission
): { extra: KvNode[]; kind: BlockKind; where: Where }[] {
	const out: { extra: KvNode[]; kind: BlockKind; where: Where }[] = [
		{
			extra: mission.extra,
			kind: "schedule",
			where: { name: "Mission settings" },
		},
	];
	const spawner = (s: Spawner | null, where: Where) => {
		if (s?.kind === "bot") {
			out.push({ extra: s.extra, kind: "bot", where });
		} else if (s?.kind === "tank") {
			out.push({ extra: s.extra, kind: "tank", where });
		}
	};
	for (const [w, wave] of mission.waves.entries()) {
		out.push({ extra: wave.extra, kind: "wave", where: waveWhere(w, wave) });
		for (const spawn of wave.spawns) {
			const where = spawnWhere(w, wave, spawn);
			out.push({ extra: spawn.extra, kind: "waveSpawn", where });
			spawner(spawn.spawner, where);
		}
	}
	for (const [m, entry] of mission.missions.entries()) {
		const where = entryWhere(m, entry);
		out.push({ extra: entry.extra, kind: "mission", where });
		spawner(entry.spawner, where);
	}
	return out;
}

/** "Spawn 2" or the WaveSpawn's own name. */
export function spawnLabel(wave: Wave, spawn: WaveSpawn): string {
	return spawn.name.trim() || `Spawn ${wave.spawns.indexOf(spawn) + 1}`;
}

/** The names the mission's own templates and its spawners' templates use. */
function templateNames(mission: Mission): Set<string> {
	return new Set(mission.templates.map((node) => node.key.toLowerCase()));
}

function botChecks(
	spawner: Spawner | null,
	where: Where,
	mission: Mission
): Check[] {
	if (spawner?.kind !== "bot") {
		return [];
	}
	const checks: Check[] = [];
	const template = spawner.template.trim();
	if (!(spawner.botClass || template)) {
		checks.push(checkAt(where, "error", "pick a class or a template"));
	}
	const known = templateNames(mission);
	if (
		template &&
		mission.bases.length === 0 &&
		!known.has(template.toLowerCase())
	) {
		checks.push(
			checkAt(
				where,
				"error",
				`template ${template} is not in this mission's templates`
			)
		);
	}
	for (const [label, value] of [
		["Health", spawner.health],
		["Scale", spawner.scale],
	] as const) {
		if (!isNumberOrBlank(value)) {
			checks.push(checkAt(where, "error", `${label} is not a number`));
		}
	}
	return checks;
}

const SPAWN_NUMBERS = [
	["How many", "totalCount"],
	["Alive at once", "maxActive"],
	["Arrive together", "spawnCount"],
	["First wait", "waitBeforeStarting"],
	["Wait between groups", "waitBetweenSpawns"],
	["Credits", "totalCurrency"],
] as const;

function spawnChecks(
	spawn: WaveSpawn,
	where: Where,
	mission: Mission
): Check[] {
	const checks: Check[] = [];
	const error = (message: string) => {
		checks.push(checkAt(where, "error", message));
	};
	if (!spawn.spawner) {
		error("add a robot or a tank to spawn");
	}
	const needsWhere = spawn.spawner && spawn.spawner.kind !== "tank";
	if (needsWhere && spawn.where.every((w) => !w.trim())) {
		error("pick at least one spawn point");
	}
	for (const [label, field] of SPAWN_NUMBERS) {
		if (!isNumberOrBlank(spawn[field])) {
			error(`${label} is not a number`);
		}
	}
	const spawnCount = Number(spawn.spawnCount || 1);
	const maxActive = Number(spawn.maxActive || 999);
	if (spawnCount > maxActive) {
		error("more arrive together than may be alive at once, so nothing spawns");
	}
	const total = Number(spawn.totalCount || 0);
	if (total > 0 && spawnCount > 0 && total % spawnCount !== 0) {
		checks.push(
			checkAt(
				where,
				"warning",
				"the total does not divide by how many arrive together, so the last group is smaller"
			)
		);
	}
	return [...checks, ...botChecks(spawn.spawner, where, mission)];
}

/** Everything that is wrong or doubtful in the mission, errors first. */
export function checkMission(mission: Mission): Check[] {
	const checks: Check[] = [];
	if (!mission.map.trim()) {
		checks.push(missionError("Pick the map the mission is for"));
	}
	if (mission.waves.length === 0) {
		checks.push(missionError("Add at least one wave"));
	}
	for (const [w, wave] of mission.waves.entries()) {
		if (wave.spawns.length === 0) {
			checks.push(checkAt(waveWhere(w, wave), "error", "sends nothing yet"));
		}
		for (const spawn of wave.spawns) {
			checks.push(...spawnChecks(spawn, spawnWhere(w, wave, spawn), mission));
		}
	}
	for (const [m, entry] of mission.missions.entries()) {
		const where = entryWhere(m, entry);
		if (!entry.spawner) {
			checks.push(checkAt(where, "error", "add a robot to send"));
		}
		checks.push(...botChecks(entry.spawner, where, mission));
	}
	if (!mission.needsRafmod) {
		for (const { extra, kind, where } of extras(mission)) {
			for (const key of nonStockKeys(kind, extra)) {
				checks.push(
					checkAt(
						where,
						"warning",
						`${key} is not a stock key. Turn on Needs rafmod if it is a rafmod key.`
					)
				);
			}
		}
	}
	const rank = (check: Check) => (check.level === "error" ? 0 : 1);
	return checks.sort((a, b) => rank(a) - rank(b));
}

/** Whether any block holds a key only rafmod reads. */
export function usesNonStockKeys(mission: Mission): boolean {
	return extras(mission).some(
		({ extra, kind }) => nonStockKeys(kind, extra).length > 0
	);
}

export interface WaveSummary {
	credits: number;
	robots: number;
	tanks: number;
}

const amount = (value: string) => {
	const n = Number(value);
	return Number.isFinite(n) ? n : 0;
};

/** Robots, tanks and credits of each wave, for the summary. */
export function summarizeWave(wave: Wave): WaveSummary {
	let credits = 0;
	let robots = 0;
	let tanks = 0;
	for (const spawn of wave.spawns) {
		credits += amount(spawn.totalCurrency);
		const count = amount(spawn.totalCount || "1");
		if (spawn.spawner?.kind === "tank") {
			tanks += count;
		} else if (spawn.support === "off") {
			robots += count;
		}
	}
	return { credits, robots, tanks };
}
