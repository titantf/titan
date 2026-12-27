// The game-mode content packs: which maps each one holds, and which map
// configs, plugins and configs name the models, materials, sounds and
// particles it must carry. `build-content-manifest.ts --pack <key>=mode:<dir>`
// resolves them (mode-assets.ts), so a file a config starts to use lands in
// the pack without a change here. The Freak Fortress pack is ff2-pack.ts.

import { FF2_PACK } from "./ff2-pack";

export interface ModePack {
	/**
	 * Configs under `addons/sourcemod/` that name assets. A path that ends in
	 * `/` takes every file in that folder and below it.
	 */
	configs: readonly string[];
	description: string;
	/** Packs whose files this one leaves out. */
	excludePacks: readonly string[];
	/**
	 * Keep the published files that the build does not find, except those a
	 * pack in `excludePacks` holds with the same content. For a pack whose
	 * files are not all named by a source in this repo.
	 */
	keepPublished?: boolean;
	key: string;
	/**
	 * Folders or files the pack must not hold because their author does not
	 * allow it. The build reports nothing for them.
	 */
	leaveOut?: readonly string[];
	/** Map names the pack must not hold, such as maps we may not re-share. */
	leaveOutMaps?: readonly string[];
	/**
	 * File lists under `game/`, tab separated, one file a line (see
	 * `extractListRefs`).
	 */
	lists?: readonly string[];
	/**
	 * Map configs under `game/custom/hub/map-cfg/`. The plugins they load are
	 * read for assets.
	 */
	mapConfigs: readonly string[];
	/** Maps in the pack: `maps/<prefix>*.bsp`. None: the pack has no maps. */
	mapPrefixes: readonly string[];
	name: string;
	/** Plugins under `addons/sourcemod/` that no map config loads. */
	plugins: readonly string[];
	/**
	 * The map list under `game/` that the servers run. The pack then holds the
	 * maps of that list and no other, so a map that comes or goes there does
	 * the same here with the next build.
	 */
	rotation?: string;
	/**
	 * The mode's plugin sources in this repo, under `game/server/plugins/`
	 * (`.sp` and `.inc`; a path that ends in `/` takes the folder and below).
	 * They name the mode's own models, materials and sounds, which the pack
	 * then carries even when the build machine has no compiled plugin.
	 */
	sources?: readonly string[];
}

/** The Amplifier building: its model, gibs and skins. */
const AMPLIFIER_SOURCES = ["Amplifier.sp", "Amplifier/"] as const;

/**
 * Mann vs Machine. The maps are the packs maps-mvm and maps-ma. The missions
 * name most files, and the lists below follow them (scripts/game/
 * mvm-assets.test.ts); ma-music-files.txt has our copies of Machine Attacks
 * music. The robot models of the old servers are in no list, so
 * published files stay.
 */
export const MVM_PACK: ModePack = {
	configs: [],
	description:
		"Icons, robot models, materials and sounds for Titan's custom Mann vs Machine missions.",
	excludePacks: ["core"],
	keepPublished: true,
	key: "mode-mvm",
	lists: [
		"custom/mvm/mission-assets.txt",
		"custom/mvm/mode-mvm-additions.txt",
		"server/ma-music-files.txt",
	],
	mapConfigs: [],
	mapPrefixes: [],
	name: "Mann vs Machine",
	plugins: [],
	sources: AMPLIFIER_SOURCES,
};

const SHARED_PACKS = ["core", MVM_PACK.key] as const;

export const MODE_PACKS: readonly ModePack[] = [
	// First: the other modes leave out what it holds.
	MVM_PACK,
	{
		// Each map the MvM servers run, so a player never downloads one on the
		// way in, and none that no server runs (titantf/titan#3114). Machine
		// Attacks is a pack of its own.
		configs: [],
		description:
			"Custom Mann vs Machine maps from Titan's map library (excluding Machine Attacks).",
		excludePacks: [...SHARED_PACKS, "maps-ma"],
		key: "maps-mvm",
		// TF2's own maps.
		leaveOutMaps: [
			"mvm_bigrock",
			"mvm_coaltown",
			"mvm_decoy",
			"mvm_ghost_town",
			"mvm_mannhattan",
			"mvm_mannworks",
			"mvm_rottenburg",
		],
		mapConfigs: [],
		mapPrefixes: ["mvm_"],
		name: "Mann vs Machine Maps",
		plugins: [],
		rotation: "server/rotations/mvm.txt",
	},
	{
		// The bosses' own files are the Freak Fortress pack (ff2-pack.ts).
		configs: [],
		description:
			"Versus Saxton Hale maps and stomp sounds. The bosses are in the Freak Fortress pack.",
		excludePacks: [...SHARED_PACKS, FF2_PACK.key],
		key: "mode-vsh",
		mapConfigs: ["freakfortress/vsh_.cfg"],
		mapPrefixes: ["vsh_"],
		name: "Versus Saxton Hale",
		plugins: [],
		sources: [...AMPLIFIER_SOURCES, "tf2x10.sp", "vshbots_move.sp"],
	},
	{
		configs: [],
		description:
			"Deathrun maps from Titan's map library, with the mode's models, materials and sounds.",
		excludePacks: SHARED_PACKS,
		key: "mode-deathrun",
		mapConfigs: ["deathrun/dr_.cfg"],
		mapPrefixes: ["dr_"],
		name: "Deathrun",
		plugins: [],
		sources: ["tf2x1000.sp", "vshbots_move.sp"],
	},
	{
		configs: [],
		description: "Surf maps from Titan's map library.",
		excludePacks: SHARED_PACKS,
		key: "mode-surf",
		mapConfigs: ["surf/surf_.cfg"],
		mapPrefixes: ["surf_"],
		name: "Surf",
		plugins: [],
	},
	{
		configs: [],
		description: "Rocket jump, sticky jump and bunny hop maps.",
		excludePacks: SHARED_PACKS,
		key: "mode-jump",
		mapConfigs: ["jump/jump_.cfg", "surf/bhop_.cfg"],
		mapPrefixes: ["jump_", "bhop_"],
		name: "Jump and Bunny Hop",
		plugins: [],
	},
	{
		configs: ["data/prophunt/"],
		description:
			"Prop Hunt maps from Titan's map library, with the mode's sounds.",
		excludePacks: SHARED_PACKS,
		key: "mode-prophunt",
		lists: ["custom/prophunt/pack-sounds.txt"],
		mapConfigs: ["prophunt/ph_.cfg"],
		mapPrefixes: ["ph_"],
		name: "Prop Hunt",
		plugins: [],
	},
	{
		configs: ["configs/szf/"],
		description:
			"Super Zombie Fortress maps from Titan's map library, with the infected models and the music.",
		excludePacks: SHARED_PACKS,
		key: "mode-szf",
		// The game cannot load toyfortressnight (titantf/titan#708); the others
		// run from the Workshop in a newer version (titantf/titan#1927)
		leaveOutMaps: [
			"szf_isaac_v2_2",
			"szf_toyfortressnight_v10",
			"szf_turtle_attack_v6e",
			"szf_turtle_defense_v2c",
		],
		mapConfigs: ["superzombiefortress/szf_.cfg"],
		mapPrefixes: ["szf_"],
		name: "Super Zombie Fortress",
		plugins: [],
	},
	{
		// Every boss profile of every pack, so a boss pack vote never leaves
		// a player without the boss (titantf/titan#43). The plugin source names
		// the mode's own pages, traps, music and ambience (#554). The maps are
		// maps-slender (#1541). Credits: docs/game/SLENDER.md.
		configs: ["configs/sf2/"],
		description:
			"Boss models, materials, sounds and particles for Slender Fortress, with the mode's pages, traps and music.",
		excludePacks: SHARED_PACKS,
		key: "mode-sf2",
		// Predator CZ forbids sharing them elsewhere. See docs/game/SLENDER.md.
		leaveOut: [
			"materials/models/predatorcz/amnesia/",
			"models/predatorcz/amnesia/",
		],
		// The source writes its overlays without `materials/` and an extension,
		// which the build does not take for a file. The list of the files on the
		// server's disk has them in full (titantf/titan#2076).
		lists: ["server/slender-files.txt"],
		mapConfigs: ["slender/slender_.cfg"],
		mapPrefixes: [],
		name: "Slender Fortress",
		plugins: [],
		// Not in git: game/scripts/fetch-sf2.sh gets it from titan's fork (#1737).
		sources: ["slender/source/"],
	},
	{
		// The maps of mode-sf2, a pack of their own (#1541).
		configs: [],
		description: "The Slender Fortress maps played on Titan servers.",
		excludePacks: SHARED_PACKS,
		key: "maps-slender",
		// Their GameBanana pages say to ask before sharing them elsewhere
		// (dust2: maybe the same map as one there). See docs/game/SLENDER.md.
		leaveOutMaps: [
			"slender_assault_final",
			"slender_de_dust2_a1_fix1",
			"slender_his_world_a3",
			"slender_turbine_lz_b6b_fix1",
		],
		mapConfigs: [],
		mapPrefixes: ["slender_"],
		name: "Slender Fortress Maps",
		plugins: [],
	},
	{
		// The maps only: Zombie Mod's plugin (#110) uses TF2's own files.
		configs: [],
		description:
			"Zombie Mod, Zombie Escape and Zombie Infection maps from Titan's map library.",
		excludePacks: SHARED_PACKS,
		key: "mode-zombie",
		mapConfigs: [],
		mapPrefixes: ["ze_", "zm_", "zom_"],
		name: "Zombie Mod and Zombie Escape",
		plugins: ["plugins/zombieescape.smx"],
	},
	{
		configs: ["configs/dodgeball/", "configs/quake/"],
		description: "Dodgeball maps from Titan's map library.",
		excludePacks: SHARED_PACKS,
		key: "mode-dodgeball",
		mapConfigs: ["dodgeball/tfdb_.cfg"],
		mapPrefixes: ["tfdb_"],
		name: "Dodgeball",
		plugins: [],
	},
];

/** The packs of a `--pack <key>=mode:` spec; `all` is every mode, in order. */
export function selectModePacks(key: string): readonly ModePack[] {
	const modes =
		key === "all" ? MODE_PACKS : MODE_PACKS.filter((mode) => mode.key === key);
	if (modes.length === 0) {
		throw new Error(
			`Unknown mode pack "${key}" (expected all, ${MODE_PACKS.map((mode) => mode.key).join(", ")})`
		);
	}
	return modes;
}
