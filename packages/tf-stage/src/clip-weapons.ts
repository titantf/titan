// Which weapon a merc has in his hands for each clip, as TF2 plays it: one
// table, every row with the game file it comes from. Stock TF2 shows or
// hides the active weapon on AE_WPN_HIDE and AE_WPN_UNHIDE animation events
// (game/client/tf/c_tf_player.cpp, FireEvent), which the class model's
// sequences carry; poses without events follow the game code named in their
// row. Event times are fractions of the sequence, read from
// models/player/<class>_animations.mdl; one inside the first frame (0.01 of
// a clip of a few seconds) counts from the start.

import type { TfClass } from "@hype/tf-equipped";

import type { HeldSlot } from "./classes";

/** A loadout slot a TF2 weapon sits in, the tools' own included. */
export type WeaponSlot = HeldSlot | "pda" | "pda2" | "building";

/** Part of a clip, start to end as fractions of its length. */
export type ClipSpan = readonly [from: number, to: number];

export interface ClipWeaponRule {
	/** Whatever is in that slot, even a weapon with its own animations. */
	anyInSlot?: true;
	/** Classes it covers; every class when left out. */
	classes?: readonly TfClass[];
	/** The clip names it covers. */
	clips: RegExp;
	/** Parts of the clip in which TF2 hides the weapon in his hands. */
	hidden?: readonly ClipSpan[];
	/** The weapon in his hands: a slot's, "held" for the one his loadout
	 * holds, or null for empty hands from start to end. */
	hold: WeaponSlot | "held" | null;
	/** The only weapons this animation is made for (items_game.txt
	 * anim_slot): his own if it is one, else the first his class has. */
	only?: readonly number[];
	/** Where this comes from. */
	source: string;
}

const MDL = "models/player/<class>_animations.mdl";
const LOSER_HIDES =
	"tf_player_shared.cpp: TF_COND_COMPETITIVE_LOSER calls SetWeaponVisible(false) on the active weapon";
const WINNER_FROM =
	"tf_playeranimstate.cpp TranslateActivity: ACT_MP_COMPETITIVE_WINNERSTATE only replaces ACT_MP_STAND_PRIMARY, ACT_MP_STAND_MELEE for Spy and ACT_MP_STAND_SECONDARY for Demoman";
const CLASS_MENU =
	"tf_classmenu.cpp g_iLegacyClassSelectWeaponSlots: the class select model holds this slot";
const PROP_TAUNT =
	"tf_weaponbase.cpp GetWorldModelIndex: a taunt item's custom_taunt_prop_per_class replaces the weapon's world model, so its AE_WPN_UNHIDE shows the prop and never the weapon";
const ANIM_SLOT = "items_game.txt anim_slot";

/** All-class melee weapons, every class's (items_game.txt anim_slot
 * MELEE_ALLCLASS with item_slot melee). */
const ALLCLASS_MELEE = [
	264, 404, 413, 423, 474, 880, 939, 954, 1013, 1071, 1123, 1127, 1181, 30_758,
] as const;

/**
 * Every clip the stage plays, first matching row first. Stances, moves and
 * gestures are TF2's per-weapon sets, named by their activity's suffix
 * (_primary, _item1); taunts and poses have rows of their own.
 */
export const CLIP_WEAPONS: readonly ClipWeaponRule[] = [
	// Poses.
	{
		clips: /^(?:loser|idle)$/u,
		hold: null,
		source: `competitive_loserstate_idle (the class model's own idle is this sequence): ${LOSER_HIDES}`,
	},
	{
		classes: ["spy"],
		clips: /^(?:winner|proud)$/u,
		hold: "melee",
		source: `competitive_winnerstate_idle (the class model's own proud is this sequence): ${WINNER_FROM}`,
	},
	{
		clips: /^(?:winner|proud)$/u,
		hold: "primary",
		source: `competitive_winnerstate_idle (the class model's own proud is this sequence): ${WINNER_FROM}`,
	},
	{
		anyInSlot: true,
		classes: ["medic"],
		clips: /^menu_idle$/u,
		hold: "secondary",
		source: `selectionMenu_Idle: ${CLASS_MENU} (LOADOUT_POSITION_SECONDARY for Medic)`,
	},
	{
		anyInSlot: true,
		classes: ["spy", "engineer"],
		clips: /^menu_idle$/u,
		hold: "melee",
		source: `selectionMenu_Idle: ${CLASS_MENU} (LOADOUT_POSITION_MELEE for Spy and Engineer)`,
	},
	{
		anyInSlot: true,
		clips: /^menu_idle$/u,
		hold: "primary",
		source: `selectionMenu_Idle: ${CLASS_MENU} (LOADOUT_POSITION_PRIMARY)`,
	},
	// Stock weapon taunts (scripts/talker/tf.txt names the weapon of each).
	{
		classes: ["scout"],
		clips: /^taunt02$/u,
		hidden: [[0.08, 0.89]],
		hold: "secondary",
		source: `tf.txt ScoutTauntSecondary (Pistol, Winger) plays taunt02; ${MDL} taunt02: AE_WPN_HIDE 0.08, AE_WPN_UNHIDE 0.89`,
	},
	{
		classes: ["scout"],
		clips: /^taunt03$/u,
		hold: "melee",
		source: `tf.txt ScoutTauntMelee (WeaponIsBat) plays taunt03; ${MDL} taunt03 has no weapon events`,
	},
	{
		classes: ["scout"],
		clips: /^taunt05$/u,
		hold: "melee",
		only: [44, 450],
		source: `tf.txt ScoutTauntGrandSlam (WeaponIsWoodBat: Sandman, WeaponIsAtomizer) plays taunt05; ${MDL} taunt05 has no weapon events`,
	},
	{
		classes: ["sniper"],
		clips: /^taunt02$/u,
		hold: "secondary",
		source: `tf.txt SniperTauntSecondary (SMG) plays taunt02; ${MDL} taunt02 has no weapon events`,
	},
	{
		classes: ["scout"],
		clips: /^taunt06$/u,
		hidden: [[0, 0.79]],
		hold: "held",
		source: `tf.txt ScoutTauntHalloween plays taunt06 with any weapon; ${MDL} taunt06: AE_WPN_HIDE 0.01, AE_WPN_UNHIDE 0.79`,
	},
	{
		clips: /^taunt06$/u,
		hidden: [[0, 0.99]],
		hold: "held",
		source: `tf.txt <Class>TauntHalloween plays taunt06 with any weapon; ${MDL} taunt06: AE_WPN_HIDE 0.01, AE_WPN_UNHIDE 0.99`,
	},
	{
		classes: ["medic"],
		clips: /^taunt07$/u,
		hidden: [[0, 0.99]],
		hold: "held",
		source: `tf.txt MedicTauntHalloween plays taunt07 with any weapon; ${MDL} taunt07: AE_WPN_HIDE 0.01, AE_WPN_UNHIDE 0.99`,
	},
	// Taunt items: the weapon is away, or a prop stands in for it.
	{
		clips: /^(?:conga|kazotsky_kick|crypt_creeper)$/u,
		hold: null,
		source: `${MDL} taunt_conga, taunt_russian, taunt_the_crypt_creeper_A1: AE_WPN_HIDE at 0 and no AE_WPN_UNHIDE`,
	},
	{
		clips: /^mannrobics(?:_b)?$/u,
		hold: null,
		source: `${MDL} taunt_aerobic_A and taunt_aerobic_B: AE_WPN_HIDE at 0 and again later, no AE_WPN_UNHIDE`,
	},
	{
		clips: /^replay$/u,
		hold: null,
		source: `${MDL} spy_replay_taunt: AE_WPN_HIDE 0.01, AE_WPN_UNHIDE 1.00, hidden from the first frame to the end`,
	},
	{
		clips: /^zoomin_broom$/u,
		hold: null,
		source: `${MDL} taunt_zoomin_broom: AE_WPN_HIDE 0, AE_WPN_UNHIDE 0.04 shows the broom: ${PROP_TAUNT}`,
	},
	{
		clips:
			/^(?:box_trot|tailored_terminal|tuefort_tango|buffoons_bivouac|scotsmans_stagger)$/u,
		hold: null,
		source: `items_game.txt: each taunt item has a custom_taunt_prop_per_class and no prop intro scene: ${PROP_TAUNT}`,
	},
	// Partner taunts: the wait loop hides the weapon and the rest keeps it away.
	{
		clips: /^(?:high_five_wait|high_five|flippin_wait|rps_start)$/u,
		hold: null,
		source: `${MDL} taunt_highFiveStart(_idle), taunt_highFiveSuccessFull, taunt_flip_start, taunt_rps_start: AE_WPN_HIDE in the first frame; an AE_WPN_UNHIDE only at 1.00, where the wait loop hides it again`,
	},
	// Weapon sets that belong to some weapons only.
	{
		clips: /_melee_allclass$/u,
		hold: "melee",
		only: ALLCLASS_MELEE,
		source: `${ANIM_SLOT} MELEE_ALLCLASS: Frying Pan, Saxxy and the other all-class melee weapons`,
	},
	{
		classes: ["scout"],
		clips: /_item1$/u,
		hold: "secondary",
		only: [46, 163, 222, 812, 833, 1145],
		source: `${ANIM_SLOT} ITEM1: Bonk! Atomic Punch, Crit-a-Cola, Mad Milk, Flying Guillotine`,
	},
	{
		classes: ["scout"],
		clips: /_item2$/u,
		hold: "primary",
		only: [45, 448, 1078],
		source: `${ANIM_SLOT} item2: Force-a-Nature, Soda Popper`,
	},
	{
		classes: ["pyro"],
		clips: /_item1$/u,
		hold: "secondary",
		only: [39, 351, 595, 740, 1081],
		source: `${ANIM_SLOT} ITEM1: Flare Gun, Detonator, Manmelter, Scorch Shot`,
	},
	{
		classes: ["heavy"],
		clips: /_item1$/u,
		hold: "secondary",
		only: [42, 159, 311, 433, 863, 1002, 1190],
		source: `${ANIM_SLOT} ITEM1: Sandvich, Dalokohs Bar, Buffalo Steak Sandvich, Second Banana`,
	},
	{
		classes: ["sniper"],
		clips: /_item1$/u,
		hold: "secondary",
		only: [58, 1083],
		source: `${ANIM_SLOT} item1: Jarate`,
	},
	{
		classes: ["sniper"],
		clips: /_item2$/u,
		hold: "primary",
		only: [56, 1005, 1092],
		source: `${ANIM_SLOT} item2: Huntsman, Fortified Compound`,
	},
	{
		classes: ["demoman"],
		clips: /_item1$/u,
		hold: "melee",
		only: [132, 172, 266, 327, 482, 1082],
		source: `${ANIM_SLOT} item1: Eyelander, Scotsman's Skullcutter, Claidheamh Mor, Nine Iron`,
	},
	{
		classes: ["engineer"],
		clips: /_item1$/u,
		hold: "secondary",
		only: [140, 1086, 30_668],
		source: `${ANIM_SLOT} item1: Wrangler, Giger Counter`,
	},
	{
		classes: ["engineer"],
		clips: /_item2$/u,
		hold: "melee",
		only: [142],
		source: `${ANIM_SLOT} item2: Gunslinger`,
	},
	{
		classes: ["spy"],
		clips: /_item1$/u,
		hold: "melee",
		only: [638],
		source: `${ANIM_SLOT} ITEM1: Sharp Dresser`,
	},
	{
		classes: ["soldier"],
		clips: /_secondary2$/u,
		hold: "secondary",
		only: [442],
		source: `${ANIM_SLOT} secondary2: Righteous Bison`,
	},
	{
		classes: ["engineer"],
		clips: /_pda$/u,
		hold: "pda",
		only: [25],
		source:
			"items_game.txt: Construction PDA, item_slot pda, the PDA animation set",
	},
	{
		classes: ["spy"],
		clips: /_pda$/u,
		hold: "pda",
		only: [27],
		source:
			"items_game.txt: Disguise Kit, item_slot pda, the PDA animation set",
	},
	{
		classes: ["engineer"],
		clips: /_building$/u,
		hold: "building",
		only: [28],
		source:
			"items_game.txt: the Engineer's builder (toolbox), item_slot building, the building animation set",
	},
	// A slot's own set: any weapon of that slot without a set of its own.
	{
		clips: /_primary$/u,
		hold: "primary",
		source: "TF2 activity set ACT_MP_*_PRIMARY: the primary weapon",
	},
	{
		clips: /_secondary$/u,
		hold: "secondary",
		source: "TF2 activity set ACT_MP_*_SECONDARY: the secondary weapon",
	},
	{
		clips: /_melee$/u,
		hold: "melee",
		source: "TF2 activity set ACT_MP_*_MELEE: the melee weapon",
	},
];

/** For a clip TF2 has no rule for: he keeps the weapon his loadout holds. */
const UNKNOWN_CLIP: ClipWeaponRule = {
	clips: /^/u,
	hold: "held",
	source: "no TF2 rule known for this clip: the loadout's held weapon",
};

function covers(rule: ClipWeaponRule, cls: string, name: string): boolean {
	const forClass =
		!rule.classes || (rule.classes as readonly string[]).includes(cls);
	return forClass && rule.clips.test(name);
}

/** The row for a class's clip, or the stand-in for one no row covers. */
export function clipWeaponRule(cls: string, name: string): ClipWeaponRule {
	return CLIP_WEAPONS.find((rule) => covers(rule, cls, name)) ?? UNKNOWN_CLIP;
}

/** The weapon a clip puts in his hands, ready for outfitFor. */
export interface ClipHold {
	/** Weapons that have animations of their own, so this clip never shows
	 * them: a slot's set leaves its item1 and all-class weapons out. */
	avoid: readonly number[];
	hidden: readonly ClipSpan[];
	hold: ClipWeaponRule["hold"];
	only?: readonly number[];
	source: string;
}

export function clipHold(cls: string, name: string): ClipHold {
	const rule = clipWeaponRule(cls, name);
	const avoid =
		rule.only || rule.anyInSlot || !rule.hold
			? []
			: CLIP_WEAPONS.filter(
					(other) =>
						other.hold === rule.hold &&
						(!other.classes ||
							(other.classes as readonly string[]).includes(cls))
				).flatMap((other) => other.only ?? []);
	return {
		avoid,
		hidden: rule.hidden ?? [],
		hold: rule.hold,
		only: rule.only,
		source: rule.source,
	};
}

/** Whether the weapon in his hands shows at `fraction` (0 to 1) of the
 * clip. A span that runs to 1 holds through the last frame. */
export function weaponShownAt(
	hidden: readonly ClipSpan[],
	fraction: number
): boolean {
	return !hidden.some(
		([from, to]) => fraction >= from && (fraction < to || to >= 1)
	);
}
