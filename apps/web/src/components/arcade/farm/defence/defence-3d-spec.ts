/**
 * Farm defence in 3D: what each thing on the field is made of. Every piece is
 * a TF2 model converted from the game files (tools/tf-assets) and served with
 * the others under /assets/tf (no three.js here). Sources: ART-CREDITS.md.
 * The crops are in defence-3d-crop-looks.ts.
 */
import type { DefenceRobotId } from "@hype/contracts/farm-defence-rules";
import type { RobotSpec } from "@hype/tf-stage";

import type { FarmPiece } from "../farm-3d-spec";
import { CROP_LOOKS } from "./defence-3d-crop-looks";
import type { Vec } from "./defence-3d-view";

/** Where the field lies on Harvest: beside the RED yard, on level ground. The
 * middle of the barn's side of the first lane, in the map's own metres, and
 * the turn about the upright from field space to the map's. */
export const DEFENCE_PLACE = {
	at: [5.9, 0, 28] as Vec,
	turn: Math.PI / 2,
} as const;

/** The parts of a model that are only a beam, a glow or clear glass in the
 * game. */
export const HIDDEN_PARTS = /laser|urinejar_glass/i;

/** The parts the game shows through glass: without it they are solid. */
export const SOLID_PARTS = /urinejar_urine/i;

/* --------------------------------- robots --------------------------------- */

/** What a robot fires at a crop. */
export type RobotShot =
	"bullets" | "flames" | "grenade" | "rocket" | "sniper" | "syringe";

export interface RobotLook {
	/** The pieces it breaks into, under models/bots/gibs. */
	gibs: readonly string[];
	/** How fast its legs go at its usual pace, 1 as in the game. */
	pace: number;
	/** Its size, 1 as in the game. */
	scale: number;
	shot: RobotShot;
	spec: RobotSpec;
}

/** The size of a robot next to the crops, 1 as in the game. */
const SIZE = 0.72;

const RUN = "run_primary";
const STAND = "stand_primary";
export const ROBOT_CLIPS = { run: RUN, stand: STAND } as const;

const parts = (bot: string, names: readonly string[]) =>
	names.map((name) => `bots/gibs/${bot}_gib_${name}`);

const robotLook = (
	cls: RobotSpec["cls"],
	weapon: string,
	look: Pick<RobotLook, "gibs" | "pace" | "shot"> & { giant?: number }
): RobotLook => ({
	gibs: look.gibs,
	pace: look.pace,
	scale: SIZE * (look.giant ?? 1),
	shot: look.shot,
	spec: {
		clips: [STAND, RUN],
		cls,
		giant: look.giant !== undefined,
		team: "blu",
		weapon: `weapons/c_models/${weapon}`,
	},
});

export const ROBOT_LOOKS: Readonly<Record<DefenceRobotId, RobotLook>> = {
	demoman: robotLook("demoman", "c_grenadelauncher/c_grenadelauncher", {
		gibs: parts("demobot", ["head", "arm1", "arm2", "leg1", "leg2", "pelvis"]),
		pace: 0.6,
		shot: "grenade",
	}),
	giant: robotLook("heavy", "c_minigun/c_minigun", {
		giant: 1.5,
		gibs: parts("heavybot", [
			"boss_head",
			"boss_chest",
			"boss_arm",
			"boss_arm2",
			"boss_leg",
			"boss_leg2",
			"boss_pelvis",
		]),
		pace: 0.4,
		shot: "bullets",
	}),
	heavy: robotLook("heavy", "c_minigun/c_minigun", {
		gibs: parts("heavybot", ["head", "chest", "arm", "arm2", "leg", "pelvis"]),
		pace: 0.5,
		shot: "bullets",
	}),
	medic: robotLook("medic", "c_syringegun/c_syringegun", {
		gibs: [
			"bots/gibs/medicbot_gib_head",
			...parts("scoutbot", ["chest", "arm1", "leg1", "leg2"]),
		],
		pace: 0.65,
		shot: "syringe",
	}),
	pyro: robotLook("pyro", "c_flamethrower/c_flamethrower", {
		gibs: parts("pyrobot", ["head", "chest", "arm1", "arm2", "leg", "pelvis"]),
		pace: 0.7,
		shot: "flames",
	}),
	scout: robotLook("scout", "c_scattergun", {
		gibs: parts("scoutbot", ["head", "chest", "arm1", "arm2", "leg1", "leg2"]),
		pace: 0.95,
		shot: "bullets",
	}),
	sniper: robotLook("sniper", "c_sniperrifle/c_sniperrifle", {
		gibs: [
			"bots/gibs/sniperbot_gib_head",
			...parts("scoutbot", ["chest", "arm2", "leg1", "leg2"]),
		],
		pace: 0.6,
		shot: "sniper",
	}),
	soldier: robotLook("soldier", "c_rocketlauncher/c_rocketlauncher", {
		gibs: parts("soldierbot", [
			"head",
			"chest",
			"arm1",
			"arm2",
			"leg1",
			"leg2",
		]),
		pace: 0.6,
		shot: "rocket",
	}),
};

/** The robots of the next wave, waiting at the way in: how many show, where
 * the first of a lane stands (in the rules' units) and how far apart. */
export const DEFENCE_QUEUE = {
	apart: 640,
	first: 8600,
	perLane: 2,
	total: { desk: 10, phone: 6 },
} as const;

/** What flies through the air on the field. */
export const FLYING = {
	bomb: "weapons/w_models/w_grenade_grenadelauncher",
	jar: "weapons/c_models/urinejar",
	rocket: "weapons/w_models/w_rocket",
	scrap: "items/currencypack_medium",
} as const;

/** The pieces of a Payload Pumpkin that blew up. */
export const PUMPKIN_PIECES = [1, 2, 3, 4].map(
	(n) => `props_halloween/pumpkin_explode_jib0${n}`
);

/* ---------------------------------- land ---------------------------------- */

/** The barn at the end of the lanes: Harvest's own, from its skybox. */
export const DEFENCE_BARN = {
	at: [-2.42, 0, 3.6],
	height: 3,
	model: "props_skybox/farm_barn",
	turn: 90,
} as const satisfies FarmPiece;

/** What lies in front of the barn once it lost this many hits. */
export const BARN_DEBRIS: readonly (FarmPiece & { from: number })[] = [
	{
		at: [-1.25, 0, 6.8],
		from: 1,
		height: 0.4,
		model: "props_farm/wood_pile",
		turn: 40,
	},
	{
		at: [-0.6, 0, 0.4],
		from: 3,
		height: 0.42,
		model: "props_farm/wood_pile",
		turn: 0,
	},
];

/** The sign the robots come in under, stretched over all five lanes, behind
 * the ones that wait so its beam hides none of them: its height and its width
 * across the lanes, in metres. */
export const DEFENCE_GATE = {
	at: [12.9, 0, 3.75] as Vec,
	height: 3,
	model: "props_farm/gate_sign001",
	width: 8.1,
} as const;

/** The yard round the field. */
export const DEFENCE_YARD: readonly FarmPiece[] = [
	{
		at: [-1.6, 0.2, 9.6],
		height: 0.42,
		model: "props_farm/haypile001",
		turn: 20,
	},
	{
		at: [13.1, 0, -1.3],
		height: 0.5,
		model: "props_farm/haypile001",
		turn: -40,
	},
	{
		at: [-1.4, 0.05, 8.7],
		height: 0.95,
		model: "props_farm/wooden_barrel",
	},
];

/** Every model the field asks for, but the robots themselves (robotModelUrl
 * in @hype/tf-stage). The asset tests hold them against the served files. */
export function defenceModels(): string[] {
	const all = new Set<string>([
		DEFENCE_BARN.model,
		DEFENCE_GATE.model,
		...Object.values(FLYING),
		...PUMPKIN_PIECES,
	]);
	const pieces = [
		...BARN_DEBRIS,
		...DEFENCE_YARD,
		...Object.values(CROP_LOOKS).flatMap((levels) =>
			levels.flatMap((look) => look.pieces)
		),
	];
	for (const { model } of pieces) {
		all.add(model);
	}
	for (const { gibs, spec } of Object.values(ROBOT_LOOKS)) {
		for (const gib of gibs) {
			all.add(gib);
		}
		if (spec.weapon) {
			all.add(spec.weapon);
		}
	}
	return [...all].sort();
}
