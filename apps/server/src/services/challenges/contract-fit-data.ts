// The stored contracts whose rule did not fit their mode or their own words
// (titantf/titan#1747), found by the check of scripts/game/law-check.ts over
// every live contract on 23 December 2026. ./contract-fit.ts puts them right
// once. A change says nothing when the row is no longer as it was then: staff
// changed it since, and their version stays.
import { type LawFilter, parseLegacyLawParameters } from "@hype/game-contract";

import { PAUSED_GAMEMODE } from "../game/challenges-contracts/game-fit";
import { BOSS_MAPS } from "../game/challenges-contracts/job-pool/seed-kit";

export type FitCollection =
	| "challenges"
	| "contract_tasks"
	| "game_mission_defs"
	| "law_modules"
	| "quests";

export interface FitRow {
	filter?: LawFilter | null;
	[field: string]: unknown;
}

/** The fields to write; null when the row is not as it was. */
type Change = (row: FitRow) => Partial<FitRow> | null;

export interface ContractFit {
	change: Change;
	collection: FitCollection;
	id: string;
	/** Finds the rows when they have no fixed id; `id` is only a name then. */
	where?: Record<string, unknown>;
}

/** No server runs the first; nothing sends the second's goal, alpha zombies. */
const NOT_COUNTED = new Set(["christmas wonderland", "*zombie mod"]);
/** law_modules: "collect_item", what the maps' items send. */
const COLLECT_ITEM = "6b17c131c0fdef37b62bb0c6";
/** law_modules: "pickup_item", which nothing sends. */
const PICKUP_ITEM = "6b17c131c0fdef37b62bb0a7";
/** law_modules: "credit" (Titan credits) and "collect_money" (MvM credits). */
const CREDIT = "6b17c131c0fdef37b62bb066";
const COLLECT_MONEY = "6b17c131c0fdef37b62bb064";
const KILL = "6b17c131c0fdef37b62bb079";
const DAMAGE = "6b17c131c0fdef37b62bb067";
/** law_modules: "ignite", setting someone on fire. */
const IGNITE = "6b17c131c0fdef37b62bb077";

const set =
	(field: string, from: unknown, to: unknown): Change =>
	(row) =>
		row[field] === from ? { [field]: to } : null;

/**
 * The objective: `to` instead of `from`, by the ids of their law modules. A
 * goal of one mode has no fixed id, so `to` is its code then.
 */
const counts =
	(from: string, to: string): Change =>
	(row) =>
		String(row.lawModuleId) === from ? { lawModuleId: to } : null;

const rule =
	(edit: (filter: LawFilter) => LawFilter | null): Change =>
	({ filter }) => {
		const next = filter ? edit(filter) : null;
		return next && { filter: next };
	};

/** All of them, or nothing. */
const both =
	(...changes: Change[]): Change =>
	(row) => {
		const patch: Partial<FitRow> = {};
		for (const change of changes) {
			const next = change({ ...row, ...patch });
			if (!next) {
				return null;
			}
			Object.assign(patch, next);
		}
		return patch;
	};

/** On hold, with its rule kept: nothing counts it today. */
const hold = rule((filter) =>
	filter.gamemodes?.any?.some((mode) => NOT_COUNTED.has(mode))
		? { ...filter, gamemodes: { ...filter.gamemodes, any: [PAUSED_GAMEMODE] } }
		: null
);

/** The event has no other player, so a rule on one never let it count. */
const nobodyElse = rule(({ target, ...filter }) => (target ? filter : null));

/** The enemies on MvM maps are robots. */
const robots = rule((filter) =>
	filter.target?.kind === "human"
		? { ...filter, target: { ...filter.target, kind: "robot" } }
		: null
);

/** Another mode instead of one that no server runs. */
const inMode = (from: string, to: string): Change =>
	rule((filter) =>
		filter.gamemodes?.any?.includes(from)
			? {
					...filter,
					gamemodes: {
						...filter.gamemodes,
						any: filter.gamemodes.any.map((mode) =>
							mode === from ? to : mode
						),
					},
				}
			: null
	);

const onMap = (from: string, to: string): Change =>
	rule((filter) =>
		filter.maps?.any?.some((map) => map.pattern === from)
			? {
					...filter,
					maps: {
						...filter.maps,
						any: filter.maps.any.map((map) =>
							map.pattern === from ? { ...map, pattern: to } : map
						),
					},
				}
			: null
	);

/** "DM Duel" was a server; the duels are played on the dm_duel maps. */
const onDuelMaps = rule(({ gamemodes, ...filter }) =>
	gamemodes?.any?.includes("*dm duel")
		? {
				...filter,
				maps: {
					any: [
						{ caseSensitive: false, match: "contains", pattern: "dm_duel" },
					],
				},
			}
		: null
);

/** "On any server": no team, and alive or not. */
const anywhere = rule((filter) => (filter.self ? { v: 1 } : null));

/** TF2's damage types of fire: flames and afterburn, a flare, a burning arrow. */
const [BURNING, ...OTHER_FIRE] = [3, 8, 17];
/** A human (BLU) against the zombies (RED), with any kind of fire. */
const firesAtZombies = rule((filter) =>
	filter.gamemodes?.any?.includes("*zombie mod") &&
	!(filter.target || filter.self?.teams?.length) &&
	filter.damageTypes?.any?.join() === String(BURNING)
		? {
				...filter,
				damageTypes: { ...filter.damageTypes, any: [BURNING, ...OTHER_FIRE] },
				self: { ...filter.self, teams: ["blue"] },
				target: { sameTeam: false, self: false, teams: ["red"] },
			}
		: null
);

const items = counts(PICKUP_ITEM, COLLECT_ITEM);
const off = set("enabled", true, false);

const fits = (
	collection: FitCollection,
	changes: Readonly<Record<string, Change>>
): ContractFit[] =>
	Object.entries(changes).map(([id, change]) => ({ change, collection, id }));

export const CONTRACT_FITS: readonly ContractFit[] = [
	...fits("challenges", {
		// Christmas Wonderland
		"6b17f60ac0fdef37b6a6e7a4": hold, // Eliminate Enemies
		"6b17f60bc0fdef37b6a6e7a5": hold, // Win Rounds
		"6b17f60bc0fdef37b6a6e7a6": hold, // Play
		"6b17f60bc0fdef37b6a6e7a7": hold, // Absorb Damage
		"6b17f60bc0fdef37b6a6e7a8": hold, // Heal Teammates
		// Zombie Mod
		"6b17f60bc0fdef37b6a6e7e4": counts(IGNITE, DAMAGE), // Damage Zombies as Last Human
		"6b17f60bc0fdef37b6a6e81a": hold, // Eliminate Alpha Zombies
		// Items on a map
		"6b17f60bc0fdef37b6a6e7b2": items, // Find Items in Orange Plaza
		"6b17f60bc0fdef37b6a6e7b5": items, // Find Items in 50 Floor Orange
		"6b17f60bc0fdef37b6a6e81c": both(
			// Find Items in Orange Transport
			items,
			onMap("cp_orange_plaza", "cp_orange_transport")
		),
		"6b17f60bc0fdef37b6a6e821": items, // Find Items in Orange X7
		"6b17f60bc0fdef37b6a6e824": items, // Find Items in Hightower
		"6b17f60bc0fdef37b6a6e829": items, // Find Items in Highertower
		"6b17f60bc0fdef37b6a6e82c": items, // Find Items in 2X Highertower
		// The rest
		"6b17f60ac0fdef37b6a6e783": anywhere, // Earn XP on any server
		"6b17f60ac0fdef37b6a6e78f": both(
			// a Deathrun step, named after VS Saxton Hale
			set("name", "Power of Hale", "Power of Death"),
			set("description", "Win as Hale", "Win as Death on Deathrun")
		),
		"6b17f60ac0fdef37b6a6e792": set(
			// Pyro War, and its rule is for Pyro
			"description",
			"Defeat the Boss as Soldier",
			"Defeat the Boss as Pyro"
		),
		"6b17f60bc0fdef37b6a6e7ad": nobodyElse, // Revive Players in Machine Attacks
		// Knockdown Pins in Bowl Alley: the pins are bots, which no kill counts
		"6b17f60bc0fdef37b6a6e7be": counts(KILL, "bowl_pin"),
		"6b17f60bc0fdef37b6a6e845": onDuelMaps, // Eliminations in DM Duel
		"6b17f60bc0fdef37b6a6e84a": robots, // Eliminate Jarated Enemies
	}),
	// The campaign contracts made from those steps
	...fits("contract_tasks", {
		"6b2bb3a14b723e50d38859ca": nobodyElse, // Revive Players: 5 revives
		"6b2bb3a14b723e50d38859d6": both(
			counts(KILL, "bowl_pin"),
			set(
				"description",
				"Knockdown Pins in Bowl Alley: 150 kills",
				"Knockdown Pins in Bowl Alley: 150 pins"
			)
		),
		"6b2bb3a14b723e50d38859ff": robots, // Eliminate Jarated Enemies: 12 kills
	}),
	...fits("game_mission_defs", {
		"6b183145c0fdef37b6008bff": both(
			// Collect Credits
			set("code", "credit", "collect_money"),
			counts(CREDIT, COLLECT_MONEY),
			nobodyElse
		),
		// Zombie: no server offers it, and who is infected changes team
		"6b183145c0fdef37b6008c01": off,
		"6b183145c0fdef37b6008c02": off,
		"6b183145c0fdef37b6008c03": off,
		"6b183145c0fdef37b6008c04": off,
		"6b183145c0fdef37b6008c05": off,
		"6b183145c0fdef37b6008c06": off,
		"6b183145c0fdef37b6008c1b": off,
		"6b183145c0fdef37b6008c11": nobodyElse, // Defend the Bomb
	}),
	...fits("law_modules", {
		"6b17c131c0fdef37b62bb0d0": set(
			"code",
			"collect_collect_table",
			"collect_table"
		),
	}),
	...fits("quests", {
		"6b17c150c0fdef37b62c7182": set(
			"description",
			"Win Rounds on Deathrun as Runner",
			"Survive and Win Rounds on Deathrun as Runner"
		),
		// 3,000 credits paid half of what 1,500 paid
		"6b17c150c0fdef37b62c7197": set("reward", 5, 10),
		"6b17c150c0fdef37b62c71dc": set(
			"description",
			"Defeat Titans on mvm_on_titan",
			"Destroy Robots on mvm_on_titan"
		),
		"6b17c150c0fdef37b62c71dd": set("reward", 10, 5),
		"6b17c150c0fdef37b62c7207": set("points", 1, 4000), // Dispense Health
		"6b17c150c0fdef37b62c7229": set(
			"description",
			"Deal Boss Damage in a Round",
			"Deal 2,500 Boss Damage in a Round"
		),
	}),
];

/**
 * Tasks of a mode that no server runs any more (#2910). The step stays the same
 * row, so whoever holds it keeps the points they have.
 */
export const CONTRACT_FITS_RETIRED_MODES: readonly ContractFit[] = [
	...fits("challenges", {
		"6b17f60bc0fdef37b6a6e855": both(
			set(
				"name",
				"Deflect Projectiles in MvM Uberupgrades",
				"Deflect Projectiles in MvM"
			),
			inMode("*uberupgrades", "*mvm*")
		),
	}),
];

/** "Damage Zombies with Fire" named neither side, so a zombie could do it (#5206). */
export const CONTRACT_FITS_ZOMBIE_MOD: readonly ContractFit[] = [
	...fits("challenges", { "6b17f60bc0fdef37b6a6e869": firesAtZombies }),
];

/** The rule the "on boss maps" jobs were written with until #5949. */
const OLD_BOSS_MAPS = "*vsh_*";

/**
 * "On boss maps" also counted on Deathrun's `vsh_dr_` maps, and not on `ff2_`
 * maps (#5949). The job pool writes new rows each day, so these are found by
 * their rule: the jobs on the board and the copies players hold.
 */
export const CONTRACT_FITS_BOSS_MAPS: readonly ContractFit[] = [
	{
		change: ({ data, filter }) => ({
			data: { ...(data as Record<string, unknown>), map: BOSS_MAPS },
			filter: {
				...(filter ?? { v: 1 }),
				maps: parseLegacyLawParameters("", BOSS_MAPS, "").filter.maps,
			},
		}),
		collection: "contract_tasks",
		id: "boss-maps",
		where: {
			"data.map": OLD_BOSS_MAPS,
			description: { $regex: "on boss maps$" },
			"filter.maps.any.pattern": "vsh_",
		},
	},
];
