/**
 * Unusual effect list generator: `bun run game:unusuals <Team Fortress 2/tf folder>`
 * (or set `TF2_DIR`). Reads the game's item schema and English names and
 * writes every list of TF2 unusual effects that titan offers:
 *
 * - `titan-plus/lost_data.sp`: Titan+ lost trails (`!lt`). The five particle
 *   points list every unusual hat effect and every unusual taunt effect; the
 *   "special" point lists the unusual taunt effects by index.
 * - `titan-cosmetics/respawn_data.sp`: respawn effects (`!re`). The Titan+
 *   list holds every unusual taunt effect.
 * - `@hype/game-contract` `unusual-lists.ts`: the same values, which the
 *   server allow-lists for `plus.set` and `cosmetics.set`.
 * - `@hype/contracts` `unusual-hat-rows.ts` and `unusual-taunt-weapon-rows.ts`:
 *   every hat, taunt and weapon effect with its name, for Unusual titles
 *   (#1449).
 *
 * Run it after every TF2 update that adds unusual effects, then compile and
 * commit. `--check` writes nothing and exits 1 when a committed list is out of
 * date.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { englishTokens, readGameText } from "./gen-taunts";
import type { KeyValues } from "./keyvalues";
import { kvBlock, kvString, parseKeyValues } from "./keyvalues";

export const LOST_DATA_PATH =
	"game/tf/addons/sourcemod/scripting/titan-plus/lost_data.sp";
export const RESPAWN_DATA_PATH =
	"game/tf/addons/sourcemod/scripting/titan-cosmetics/respawn_data.sp";
export const UNUSUAL_LISTS_PATH =
	"packages/game-contract/src/domains/presentation-gamemodes/unusual-lists.ts";

/** The effects of Unusual titles, split by what TF2 puts them on. */
const EFFECT_ROW_FILES: {
	constant: string;
	kinds: EffectKind[];
	path: string;
	what: string;
}[] = [
	{
		constant: "UNUSUAL_HAT_ROWS",
		kinds: ["hat"],
		path: "packages/contracts/src/unusual-hat-rows.ts",
		what: "a hat",
	},
	{
		constant: "UNUSUAL_TAUNT_WEAPON_ROWS",
		kinds: ["taunt", "weapon"],
		path: "packages/contracts/src/unusual-taunt-weapon-rows.ts",
		what: "a taunt or a weapon",
	},
];

export type EffectKind = "hat" | "taunt" | "weapon";

export interface UnusualEffect {
	/** `attach particle effect` value. */
	id: number;
	kind: EffectKind;
	/** English name, without the team. */
	name: string;
	/** Particle system name. */
	system: string;
	/** Team of a team-coloured effect (one effect per team in the schema). */
	team?: "red" | "blue";
}

/** The schema blocks titan offers, and what kind of effect each holds. */
const SCHEMA_BLOCKS: [string, EffectKind][] = [
	["cosmetic_unusual_effects", "hat"],
	["taunt_unusual_effects", "taunt"],
	["weapon_unusual_effects", "weapon"],
];

const TEAM_RED = "teamcolor_red";
const TEAM_BLUE = "teamcolor_blue";

/**
 * Lost-trail particles that are not in the item schema but ship with the
 * game (kept from the legacy menu).
 */
export const LOST_EXTRAS: [string, string][] = [
	["unusual_storm_blood", "Unused Blood Rain"],
	["unusual_symbols_parent_ice", "Unused Ice Ring"],
];

/** Titan+ respawn effects that are game particles, not unusual effects (legacy menu). */
export const RESPAWN_EXTRAS: [string, string][] = [
	["lava_smoke_02", "Lava Smoke"],
	["moon_drill_rock_debris", "Moon Drill Rock Debris"],
	["merasmus_tp", "Merasmus Teleport"],
	["eyeboss_tp_vortex", "Monoculus Teleport Vortex"],
	["eyeboss_death_vortex", "Monoculus Death Vortex"],
	["halloween_boss_summon", "Halloween Boss Summon"],
	["halloween_boss_death", "Halloween Boss Death"],
	["god_rays", "God Rays"],
	["crate_drop", "Crate Drop"],
	["bl_killtaunt", "Shred Alert"],
	["tada_default", "TADA"],
	["hammer_lock_vanish01", "Hammer Lock Vanish"],
	["teleported_mvm_bot", "Teleported Bot"],
	["target_break", "Target Break"],
	["woodSmoke", "Wood Smoke"],
	["woodSplinter", "Wood Splinter"],
	["env_grinder_oilspray", "Cash Splash"],
	["tfc_sniper_mist", "Blood Mist"],
	["rd_robot_explosion", "Robot Explosion"],
	["bday_confetti", "Birthday Confetti"],
];

/** Respawn effects anyone may pick (legacy menu). */
export const RESPAWN_FREE: [string, string][] = [
	["teleported_blue", "Teleported (BLU)"],
	["teleported_red", "Teleported (RED)"],
	["teleportedin_blue", "Teleported In (BLU)"],
	["teleportedin_red", "Teleported In (RED)"],
];

/**
 * Menu values are written as `value:name`, so a name must not hold a colon,
 * and SourcePawn menu info strings are short.
 */
const NAME_MAX = 48;

function teamOf(system: string): UnusualEffect["team"] {
	if (system.includes(TEAM_RED)) {
		return "red";
	}
	return system.includes(TEAM_BLUE) ? "blue" : undefined;
}

/** The effect's name, or its other team's name for a team colour without its own. */
function effectName(
	system: string,
	team: UnusualEffect["team"],
	named: Map<string, string>
): string | undefined {
	const own = named.get(system);
	if (own || !team) {
		return own;
	}
	const partner =
		team === "blue"
			? system.replace(TEAM_BLUE, TEAM_RED)
			: system.replace(TEAM_RED, TEAM_BLUE);
	return named.get(partner);
}

/** The `[index, particle system]` pairs of one schema block. */
function blockSystems(block: KeyValues): [number, string][] {
	const out: [number, string][] = [];
	for (const [key, raw] of Object.entries(block)) {
		const id = Number(key);
		const system =
			typeof raw === "object" ? kvString(raw, "system") : undefined;
		if (Number.isInteger(id) && system) {
			out.push([id, system]);
		}
	}
	return out;
}

/**
 * Every unusual hat, taunt and weapon effect of the schema, newest (highest
 * index) first in each kind. A team-coloured effect without its own English name
 * takes the name of its other team. Effects the game gives no name are left
 * out and returned in `skipped`.
 */
export function collectEffects(
	itemsGame: KeyValues,
	tokens: Map<string, string>
): { effects: UnusualEffect[]; skipped: string[] } {
	const particles = kvBlock(
		kvBlock(itemsGame, "items_game"),
		"attribute_controlled_attached_particles"
	);
	const effects: UnusualEffect[] = [];
	const skipped: string[] = [];
	for (const [block, kind] of SCHEMA_BLOCKS) {
		const systems = blockSystems(kvBlock(particles, block));
		const named = new Map<string, string>();
		for (const [id, system] of systems) {
			const name = tokens.get(`attrib_particle${id}`);
			if (name) {
				named.set(system, name);
			}
		}
		for (const [id, system] of systems) {
			const team = teamOf(system);
			const name = effectName(system, team, named);
			if (!name) {
				skipped.push(`${id} ${system}`);
				continue;
			}
			if (name.includes(":") || name.length > NAME_MAX) {
				throw new Error(`effect ${id}: name not usable in a menu (${name})`);
			}
			effects.push({ id, kind, name, system, ...(team ? { team } : {}) });
		}
	}
	const kindOrder: EffectKind[] = ["hat", "taunt", "weapon"];
	effects.sort(
		(a, b) =>
			kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || b.id - a.id
	);
	return { effects, skipped };
}

/** "Fimbulwinter (RED)": the team is part of the name of a single-team particle. */
export function teamLabel(effect: UnusualEffect): string {
	if (effect.team === "red") {
		return `${effect.name} (RED)`;
	}
	return effect.team === "blue" ? `${effect.name} (BLU)` : effect.name;
}

export interface UnusualLists {
	/** Lost trails, five particle points: hat effects, extras, then taunt effects. */
	lost: [string, string][];
	/** Index in `lost` where the taunt effects start. */
	lostTauntFrom: number;
	/** Titan+ respawn effects: taunt effects, then the extras. */
	respawnPlus: [string, string][];
	/** Lost trails, special point: taunt effect indexes (the game picks the team colour). */
	special: [string, string][];
}

export function buildLists(effects: UnusualEffect[]): UnusualLists {
	const hats = effects.filter((effect) => effect.kind === "hat");
	const taunts = effects.filter((effect) => effect.kind === "taunt");
	const asParticle = (effect: UnusualEffect): [string, string] => [
		effect.system,
		teamLabel(effect),
	];
	const lost = [...hats.map(asParticle), ...LOST_EXTRAS];
	const lostTauntFrom = lost.length;
	lost.push(...taunts.map(asParticle));
	// The attribute takes the red index; the game shows the blue particle on BLU.
	const special = taunts
		.filter((effect) => effect.team !== "blue")
		.map((effect): [string, string] => [
			String(effect.id),
			effect.team ? `${effect.name} (Team Colored)` : effect.name,
		]);
	const respawnPlus = [...taunts.map(asParticle), ...RESPAWN_EXTRAS];
	for (const [label, list] of [
		["lost", lost],
		["special", special],
		["respawn", respawnPlus],
	] as const) {
		const seen = new Set<string>();
		for (const [value] of list) {
			if (seen.has(value)) {
				throw new Error(`${label}: ${value} listed twice`);
			}
			seen.add(value);
		}
	}
	return { lost, lostTauntFrom, special, respawnPlus };
}

const spString = (text: string) =>
	`"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

function spArray(name: string, values: string[]): string {
	return `char ${name}[][] =\n{\n${values.map((value) => `\t${spString(value)}`).join(",\n")}\n};`;
}

const GENERATED = (what: string) =>
	`// GENERATED by \`bun run game:unusuals <Team Fortress 2/tf folder>\`
// (scripts/game/gen-unusuals.ts) from the game's item schema:
// ${what}. Do not edit by hand: run it again after a TF2 update that adds unusual
// effects. The server allow-lists the same values (@hype/game-contract
// unusual-lists.ts, written by the same run).`;

export function renderLostData(lists: UnusualLists): string {
	const taunts = lists.lost.length - lists.lostTauntFrom;
	return `// titan-plus: lost trail tables.
${GENERATED("every unusual hat and taunt effect")}

// Particles of the five attachment points: ${lists.lostTauntFrom} hat effects (newest
// first, then particles the game ships outside the schema), from
// g_iLostTauntFrom[0] on ${taunts} taunt effects (newest first).
int g_iLostTauntFrom[] =
{
	${lists.lostTauntFrom}
};

${spArray(
	"g_sLostParticles",
	lists.lost.map(([value]) => value)
)}

${spArray(
	"g_sLostNames",
	lists.lost.map(([, name]) => name)
)}

// The "special" point: unusual taunt effect indexes for the \`attach particle
// effect\` attribute (${lists.special.length}, newest first).
${spArray(
	"g_sLostSpecial",
	lists.special.map(([value]) => value)
)}

${spArray(
	"g_sLostSpecialNames",
	lists.special.map(([, name]) => name)
)}
`;
}

export function renderRespawnData(lists: UnusualLists): string {
	return `// titan-cosmetics: respawn effect tables.
${GENERATED("every unusual taunt effect")}

// Free respawn effects (${RESPAWN_FREE.length}).
${spArray(
	"g_sRespawnFree",
	RESPAWN_FREE.map(([value]) => value)
)}

${spArray(
	"g_sRespawnFreeNames",
	RESPAWN_FREE.map(([, name]) => name)
)}

// Titan+ respawn effects (${lists.respawnPlus.length}): the unusual taunt effects, newest
// first, then other game particles.
${spArray(
	"g_sRespawnPlus",
	lists.respawnPlus.map(([value]) => value)
)}

${spArray(
	"g_sRespawnPlusNames",
	lists.respawnPlus.map(([, name]) => name)
)}
`;
}

function tsArray(name: string, doc: string, values: string[]): string {
	return `/** ${doc} */
export const ${name} = [
${values.map((value) => `\t${JSON.stringify(value)},`).join("\n")}
] as const;`;
}

export function renderUnusualLists(lists: UnusualLists): string {
	return `// Allow-listed TF2 unusual effects of \`plus.set\` (lost trails) and
// \`cosmetics.set\` (Titan+ respawn effects).
//
// GENERATED by \`bun run game:unusuals <Team Fortress 2/tf folder>\`
// (scripts/game/gen-unusuals.ts) from the game's item schema, together with
// the plugin tables titan-plus/lost_data.sp and titan-cosmetics/respawn_data.sp.
// Do not edit by hand.

${tsArray(
	"LOST_TRAIL_PARTICLES",
	"Lost-trail particles for the five attachment points: every unusual hat and taunt effect.",
	lists.lost.map(([value]) => value)
)}

${tsArray(
	"LOST_TRAIL_SPECIAL",
	'"Special" lost trail: unusual taunt effect indexes (`attach particle effect` attribute).',
	lists.special.map(([value]) => value)
)}

${tsArray(
	"RESPAWN_EFFECTS_FREE",
	"Respawn effects anyone may pick.",
	RESPAWN_FREE.map(([value]) => value)
)}

${tsArray(
	"RESPAWN_EFFECTS_PLUS",
	"Titan+ respawn effects: every unusual taunt effect, then other game particles.",
	lists.respawnPlus.map(([value]) => value)
)}
`;
}

/**
 * The files with the effects of Unusual titles: one row per effect. A team-coloured effect is
 * one effect to a player, so its blue twin is left out (the red id stands for
 * both, as TF2's own items store it).
 */
export function renderEffectRows(effects: UnusualEffect[]): [string, string][] {
	const systems = new Set(effects.map((effect) => effect.system));
	const rows = effects.filter(
		(effect) =>
			effect.team !== "blue" ||
			!systems.has(effect.system.replace(TEAM_BLUE, TEAM_RED))
	);
	return EFFECT_ROW_FILES.map(({ constant, kinds, path, what }) => [
		path,
		`// Every TF2 unusual effect of ${what} (#1449).
//
// GENERATED by \`bun run game:unusuals <Team Fortress 2/tf folder>\`
// (scripts/game/gen-unusuals.ts) from the game's item schema. Do not edit by
// hand: run it again after a TF2 update that adds unusual effects.

/** "id|kind|particle system|name", newest first in each kind; a team-coloured effect once, by its red id. */
export const ${constant} = [
${rows
	.filter(({ kind }) => kinds.includes(kind))
	.map(
		({ id, kind, name, system }) =>
			`\t${JSON.stringify([id, kind, system, name].join("|"))},`
	)
	.join("\n")}
] as const;
`,
	]);
}

/** The files for the game files under `tfDir` (the `tf` folder of TF2). */
export function generateUnusualFiles(tfDir: string): {
	files: [string, string][];
	lists: UnusualLists;
	skipped: string[];
} {
	const itemsGame = join(tfDir, "scripts/items/items_game.txt");
	const english = join(tfDir, "resource/tf_english.txt");
	for (const path of [itemsGame, english]) {
		if (!existsSync(path)) {
			throw new Error(`not found: ${path}`);
		}
	}
	const { effects, skipped } = collectEffects(
		parseKeyValues(readGameText(itemsGame)),
		englishTokens(parseKeyValues(readGameText(english)))
	);
	if (!effects.some((effect) => effect.kind === "taunt")) {
		throw new Error("the item schema holds no unusual taunt effects");
	}
	const lists = buildLists(effects);
	return {
		files: [
			[LOST_DATA_PATH, renderLostData(lists)],
			[RESPAWN_DATA_PATH, renderRespawnData(lists)],
			[UNUSUAL_LISTS_PATH, renderUnusualLists(lists)],
			...renderEffectRows(effects),
		],
		lists,
		skipped,
	};
}

function main(): void {
	const args = process.argv.slice(2);
	const check = args.includes("--check");
	const tfDir =
		args.find((arg) => !arg.startsWith("--")) ?? process.env.TF2_DIR;
	if (!tfDir) {
		console.error(
			"usage: bun run game:unusuals <path to Team Fortress 2/tf> [--check]"
		);
		process.exit(2);
	}
	const { files, lists, skipped } = generateUnusualFiles(tfDir);
	const summary = `${lists.lost.length} lost trails, ${lists.special.length} special, ${lists.respawnPlus.length} Titan+ respawn effects`;
	if (skipped.length > 0) {
		console.log(`left out (no English name): ${skipped.join(", ")}`);
	}
	const stale: string[] = [];
	for (const [path, text] of files) {
		const target = join(import.meta.dir, "..", "..", path);
		const current = existsSync(target) ? readFileSync(target, "utf8") : "";
		if (current === text) {
			continue;
		}
		stale.push(path);
		if (!check) {
			writeFileSync(target, text);
			console.log(`wrote ${path}`);
		}
	}
	if (stale.length === 0) {
		console.log(`unusual effect lists are up to date (${summary})`);
		return;
	}
	if (check) {
		console.error(
			`out of date: ${stale.join(", ")} (the game has ${summary}): run bun run game:unusuals`
		);
		process.exit(1);
	}
	console.log(summary);
}

if (import.meta.main) {
	main();
}
