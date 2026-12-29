// How each robot head item looks (#1718): its picture and the game model behind
// it, the same model the head has on the ground in Mann vs. Machine
// (titan-mvm/heads-pure.sp, Heads_Model). Giants and bosses share a model;
// Sniper, Medic, Spy and Engineer have no giant head of their own, so theirs is
// the normal head, larger. The models are BLU, like the robots.

import { BOSS_HEADS } from "./boss-heads";
import { SLENDER_HEADS } from "./slender-heads";

/** Which robot a head came from. */
export type RobotHeadKind = "boss" | "buster" | "giant" | "robot";

export interface RobotHeadLook {
	/** The head of a giant or a boss: its picture fills more of the frame. */
	giant: boolean;
	/** The converted game model, a file in ROBOT_HEAD_MODEL_DIR. */
	model: string;
	/** Name of the picture, without its folder and ending. */
	name: string;
	/**
	 * Turn that stands the model up facing the viewer (radians around x, y and
	 * z, z first). Most models already stand; the Engineer's lies on its back.
	 */
	pose?: readonly [number, number, number];
	/** The colour variant of a model whose variants are no teams; the BLU one if absent. */
	skin?: number;
}

/** Where the converted models are served. */
export const ROBOT_HEAD_MODEL_DIR = "/assets/tf2/heads/";

/** The Engineer's model has its top along z and its face along -x. */
const ENGINEER_POSE = [-Math.PI / 2, 0, Math.PI / 2] as const;

const PICTURE_DIR = "art/items/";

/** The game's name of each class, by TFClassType (1 to 9). */
const CLASSES = [
	"scout",
	"sniper",
	"soldier",
	"demo",
	"medic",
	"heavy",
	"pyro",
	"spy",
	"engineer",
] as const;

/** The classes whose giants have a head model of their own. */
const OWN_GIANT_HEAD: ReadonlySet<string> = new Set([
	"scout",
	"soldier",
	"demo",
	"heavy",
	"pyro",
]);

/** A game model path as the converter (tools/tf-assets/mdl_glb.py) names it. */
const glb = (path: string): string => `models__bots__${path}.glb`;

function classModel(tfClass: string, giant: boolean): string {
	if (tfClass === "engineer") {
		return glb("bot_worker__bot_worker_head_gib");
	}
	return glb(
		giant && OWN_GIANT_HEAD.has(tfClass)
			? `gibs__${tfClass}bot_gib_boss_head`
			: `gibs__${tfClass}bot_gib_head`
	);
}

const BUSTER: RobotHeadLook = {
	giant: false,
	model: glb("demo__bot_sentry_buster"),
	name: "robot-head-buster",
};

const classLook = (tfClass: string, giant: boolean): RobotHeadLook => ({
	giant,
	model: classModel(tfClass, giant),
	name: `robot-head-${tfClass}${giant ? "-giant" : ""}`,
	...(tfClass === "engineer" ? { pose: ENGINEER_POSE } : {}),
});

/** Every look: nine classes, normal and giant, and the Sentry Buster. */
export const ROBOT_HEAD_LOOKS: readonly RobotHeadLook[] = [
	...CLASSES.flatMap((tfClass) => [
		classLook(tfClass, false),
		classLook(tfClass, true),
	]),
	BUSTER,
];

/** The bosses whose model has its top along z and its face along -y. */
const LYING_POSE = [-Math.PI / 2, 0, 0] as const;
const LYING_BOSSES: ReadonlySet<string> = new Set([
	"demopan",
	"graymann",
	"seeldier",
	"seeman",
	"vagineer_hale",
]);

/** The heads of Freak Fortress bosses (#4163), each from the boss's own model. */
export const BOSS_HEAD_LOOKS: readonly RobotHeadLook[] = BOSS_HEADS.map(
	({ key }) => ({
		giant: true,
		model: `boss-head-${key}.glb`,
		name: `boss-head-${key}`,
		...(LYING_BOSSES.has(key) ? { pose: LYING_POSE } : {}),
	})
);

/** The heads of Slender Fortress bosses (#4593): their models are stored upright. */
export const SLENDER_HEAD_LOOKS: readonly RobotHeadLook[] = SLENDER_HEADS.map(
	({ key, skin = 0 }) => ({
		giant: true,
		model: `boss-head-sf-${key}.glb`,
		name: `boss-head-sf-${key}`,
		skin,
	})
);

const ALL_LOOKS = [
	...ROBOT_HEAD_LOOKS,
	...BOSS_HEAD_LOOKS,
	...SLENDER_HEAD_LOOKS,
];

/** The picture path of a boss's head, as the item stores it. */
export const bossHeadPicture = (key: string): string =>
	`${PICTURE_DIR}boss-head-${key}.webp`;

/** The picture path of a Slender Fortress boss's head, as the item stores it. */
export const slenderHeadPicture = (key: string): string =>
	`${PICTURE_DIR}boss-head-sf-${key}.webp`;

/** The picture path of a robot's head, as the item stores it. */
export function robotHeadPicture(
	kind: RobotHeadKind,
	classType: number
): string {
	const tfClass = CLASSES[classType - 1];
	const look =
		kind === "buster" || !tfClass
			? BUSTER
			: classLook(tfClass, kind !== "robot");
	return `${PICTURE_DIR}${look.name}.webp`;
}

/** The look a stored picture shows; none for any other picture. */
export function robotHeadLookOf(
	picture: string | null | undefined
): RobotHeadLook | undefined {
	return ALL_LOOKS.find(
		({ name }) => picture?.endsWith(`${PICTURE_DIR}${name}.webp`) === true
	);
}

/** The served URL of every head model. */
export const robotHeadModelFiles = (): string[] => [
	...new Set(ALL_LOOKS.map(({ model }) => `${ROBOT_HEAD_MODEL_DIR}${model}`)),
];
