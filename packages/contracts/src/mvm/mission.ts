// The Mission Maker's document (#919): one MvM mission as the editor holds
// it, written out as a .pop by ./pop-export and read back by ./pop-import.
// Numbers stay the text the maker typed ("" leaves the key out), so a mission
// reads back exactly as it was written. Keys the editor has no field for,
// rafmod's own included, are kept as KeyValues in `extra` and written as is.

import type { KvNode } from "./keyvalues";

export const BOT_CLASSES = [
	"Scout",
	"Soldier",
	"Pyro",
	"Demoman",
	"Heavyweapons",
	"Engineer",
	"Medic",
	"Sniper",
	"Spy",
] as const;
export type BotClass = (typeof BOT_CLASSES)[number];

export const SKILLS = ["Easy", "Normal", "Hard", "Expert"] as const;
export type Skill = (typeof SKILLS)[number];

export const WEAPON_RESTRICTIONS = [
	"MeleeOnly",
	"PrimaryOnly",
	"SecondaryOnly",
] as const;
export type WeaponRestriction = (typeof WEAPON_RESTRICTIONS)[number];

export const BEHAVIORS = ["Mobber", "Push"] as const;
export type Behavior = (typeof BEHAVIORS)[number];

/** The stock TFBot `Attributes` flags. */
export const BOT_ATTRIBUTES = [
	"MiniBoss",
	"UseBossHealthBar",
	"AlwaysCrit",
	"AlwaysFireWeapon",
	"Aggressive",
	"IgnoreFlag",
	"IgnoreEnemies",
	"HoldFireUntilFullReload",
	"SpawnWithFullCharge",
	"SuppressFire",
	"DisableDodge",
	"RemoveOnDeath",
	"BecomeSpectatorOnDeath",
	"RetainBuildings",
	"TeleportToHint",
	"AutoJump",
	"AirChargeOnly",
	"Parachute",
	"ProjectileShield",
	"VaccinatorBullets",
	"VaccinatorBlast",
	"VaccinatorFire",
	"BulletImmune",
	"BlastImmune",
	"FireImmune",
] as const;

export const OBJECTIVES = [
	"DestroySentries",
	"Sniper",
	"Spy",
	"Engineer",
] as const;
export type Objective = (typeof OBJECTIVES)[number];

/** Off, `Support 1` (spawns for the whole wave) or `Support Limited`. */
export const SUPPORT_MODES = ["off", "unlimited", "limited"] as const;
export type SupportMode = (typeof SUPPORT_MODES)[number];

/** Valve's MvM maps; any other map name can be typed. */
export const STOCK_MVM_MAPS = [
	"mvm_bigrock",
	"mvm_coaltown",
	"mvm_decoy",
	"mvm_ghost_town",
	"mvm_mannhattan",
	"mvm_mannworks",
	"mvm_rottenburg",
] as const;

/** The robot templates TF2 ships, named by `#base` lines. */
export const STOCK_BASES = ["robot_standard.pop", "robot_giant.pop"] as const;

export interface AttributeRow {
	id: string;
	name: string;
	value: string;
}

export interface ItemAttributes {
	attributes: AttributeRow[];
	id: string;
	item: string;
}

export interface Bot {
	attributes: string[];
	behavior: Behavior | "";
	/** "" when the template names the class. */
	botClass: BotClass | "";
	characterAttributes: AttributeRow[];
	classIcon: string;
	extra: KvNode[];
	health: string;
	id: string;
	itemAttributes: ItemAttributes[];
	items: string[];
	kind: "bot";
	name: string;
	scale: string;
	/** "" when the template sets it. */
	skill: Skill | "";
	template: string;
	weaponRestrictions: WeaponRestriction | "";
}

export interface Tank {
	extra: KvNode[];
	health: string;
	id: string;
	kind: "tank";
	name: string;
	skin: string;
	speed: string;
	startNode: string;
}

/** Squad, RandomChoice, Mob or SentryGun, kept exactly as written. */
export interface RawSpawner {
	id: string;
	kind: "raw";
	node: KvNode;
}

export type Spawner = Bot | RawSpawner | Tank;

export interface WaveSpawn {
	afterDeath: boolean;
	extra: KvNode[];
	id: string;
	maxActive: string;
	name: string;
	spawnCount: string;
	spawner: Spawner | null;
	support: SupportMode;
	totalCount: string;
	totalCurrency: string;
	waitBeforeStarting: string;
	waitBetweenSpawns: string;
	waitForAllDead: string;
	waitForAllSpawned: string;
	where: string[];
}

export interface Wave {
	checkpoint: boolean;
	extra: KvNode[];
	id: string;
	/** Fires the map's wave_start_relay and wave_finished_relay. */
	relays: boolean;
	spawns: WaveSpawn[];
	waitWhenDone: string;
}

/** A support mission: snipers, spies, engineers or sentry busters. */
export interface MissionEntry {
	beginAtWave: string;
	cooldownTime: string;
	desiredCount: string;
	extra: KvNode[];
	id: string;
	initialCooldown: string;
	objective: Objective;
	runForWaves: string;
	spawner: Spawner | null;
	where: string[];
}

export interface Mission {
	advanced: boolean;
	bases: string[];
	canBotsAttackInSpawn: boolean;
	eventHalloween: boolean;
	extra: KvNode[];
	fixedRespawnWaveTime: boolean;
	map: string;
	missions: MissionEntry[];
	name: string;
	needsRafmod: boolean;
	respawnWaveTime: string;
	schema: 1;
	startingCurrency: string;
	/** The `Templates` block: each child is one template. */
	templates: KvNode[];
	waves: Wave[];
}

/** A short random id for list keys; never written to the .pop. */
export const newId = (): string => Math.random().toString(36).slice(2, 10);

export const newBot = (): Bot => ({
	attributes: [],
	behavior: "",
	botClass: "Scout",
	characterAttributes: [],
	classIcon: "",
	extra: [],
	health: "",
	id: newId(),
	itemAttributes: [],
	items: [],
	kind: "bot",
	name: "",
	scale: "",
	skill: "Normal",
	template: "",
	weaponRestrictions: "",
});

export const newTank = (): Tank => ({
	extra: [],
	health: "20000",
	id: newId(),
	kind: "tank",
	name: "tankboss",
	skin: "",
	speed: "75",
	startNode: "boss_path_1",
});

export const newWaveSpawn = (): WaveSpawn => ({
	afterDeath: false,
	extra: [],
	id: newId(),
	maxActive: "8",
	name: "",
	spawnCount: "4",
	spawner: newBot(),
	support: "off",
	totalCount: "16",
	totalCurrency: "100",
	waitBeforeStarting: "0",
	waitBetweenSpawns: "10",
	waitForAllDead: "",
	waitForAllSpawned: "",
	where: ["spawnbot"],
});

export const newWave = (): Wave => ({
	checkpoint: true,
	extra: [],
	id: newId(),
	relays: true,
	spawns: [newWaveSpawn()],
	waitWhenDone: "65",
});

export const newMissionEntry = (): MissionEntry => ({
	beginAtWave: "1",
	cooldownTime: "40",
	desiredCount: "2",
	extra: [],
	id: newId(),
	initialCooldown: "30",
	objective: "Sniper",
	runForWaves: "1",
	spawner: { ...newBot(), botClass: "Sniper" },
	where: ["spawnbot_mission_sniper"],
});

export const newMission = (): Mission => ({
	advanced: false,
	bases: [...STOCK_BASES],
	canBotsAttackInSpawn: false,
	eventHalloween: false,
	extra: [],
	fixedRespawnWaveTime: false,
	map: "mvm_decoy",
	missions: [],
	name: "New mission",
	needsRafmod: false,
	respawnWaveTime: "6",
	schema: 1,
	startingCurrency: "400",
	templates: [],
	waves: [newWave()],
});

/** A deep copy whose every `id` is new, for Duplicate. */
export function withNewIds<T>(value: T): T {
	const copy = structuredClone(value);
	const stack: unknown[] = [copy];
	while (stack.length > 0) {
		const item = stack.pop();
		if (Array.isArray(item)) {
			stack.push(...item);
		} else if (item && typeof item === "object") {
			const record = item as Record<string, unknown>;
			if (typeof record.id === "string") {
				record.id = newId();
			}
			stack.push(...Object.values(record));
		}
	}
	return copy;
}

const NOT_SLUG = /[^a-z0-9]+/g;
const EDGE_UNDERSCORES = /^_+|_+$/g;

/** The .pop file name the server loads it as: `<map>_<mission>.pop`. */
export function popFileName(mission: Pick<Mission, "map" | "name">): string {
	const slug = mission.name
		.toLowerCase()
		.replaceAll(NOT_SLUG, "_")
		.replaceAll(EDGE_UNDERSCORES, "");
	const map = mission.map.trim() || "mvm_map";
	return `${map}_${slug || "mission"}.pop`;
}
