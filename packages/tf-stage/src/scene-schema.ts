// An Easy SFM scene as a document: who is on stage wearing what for which
// team, the clip each plays from when, where each looks, the TF2 map and
// spot it stands in, where the camera goes, the light, the look, the
// background and how long it runs. Versioned, so a saved scene still opens
// after the format grows: parseScene reads every version there has been.
// The loadouts service stores these documents and validates them with
// sceneSchema.

import { TF_CLASSES } from "@hype/tf-equipped";
import { z } from "zod";
import { CAMERA_PRESETS } from "./camera";

import { HELD_ORDER } from "./classes";
import { GAZE_PITCH, GAZE_YAW } from "./gaze";
import { hexColorSchema } from "./hex-color";
import { LIGHT_IDS } from "./lighting";
import { LOOK_IDS } from "./look";
import { TEAM_IDS } from "./team";

export const SCENE_SCHEMA_VERSION = 1;

/** The longest scene, in seconds. */
export const MAX_SCENE_SECONDS = 60;
export const MAX_SCENE_MERCS = 6;
export const MAX_SCENE_PROPS = 24;
export const MAX_CAMERA_KEYS = 32;
/** The least and the most a camera key zooms. */
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 8;

/** How far from the stage's origin anything may stand, in metres: half of
 * the widest map Source can hold (32768 units), so a merc or the camera can
 * go anywhere in a map from any of its spots. */
export const STAGE_EXTENT = 420;
const coordinate = z.number().min(-STAGE_EXTENT).max(STAGE_EXTENT);
const vec3 = z.tuple([coordinate, coordinate, coordinate]);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/, "Not an id");
/** A map or spot id from the maps index, such as "ctf_2fort". */
const mapId = z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/, "Not a map id");

/** One item a merc wears or holds: the shape a saved loadout stores. */
export const loadoutItemSchema = z
	.object({
		australium: z.boolean().optional(),
		defindex: z.number().int().min(0).max(1_000_000),
		festive: z.boolean().optional(),
		/** TF2's id of a killstreak weapon's eye effect. */
		killstreaker: z.number().int().min(1).max(100_000).optional(),
		/** Paint as a 24 bit RGB colour, the way TF2 stores it. */
		paint: z.number().int().min(0).max(0xff_ff_ff).optional(),
		/** TF2's id of a killstreak weapon's sheen. */
		sheen: z.number().int().min(1).max(64).optional(),
		/** The war paint or skin of a weapon, by its paint kit's number. */
		skin: z.number().int().min(0).max(1_000_000).optional(),
		slot: z.enum([
			"primary",
			"secondary",
			"melee",
			"pda",
			"pda2",
			"building",
			"cosmetic",
		]),
		style: z.number().int().min(0).max(64).optional(),
		/** Unusual effect id from TF2's effects list. */
		unusual: z.number().int().min(1).max(100_000).optional(),
		/** How worn the war paint is: 1 (Factory New) to 5. */
		wear: z.number().int().min(1).max(5).optional(),
	})
	.strict();

export type LoadoutItem = z.infer<typeof loadoutItemSchema>;

/** A clip by its id in the class's clip index, such as "kazotsky_kick". */
const clipName = z.string().regex(/^[a-z0-9_]{1,64}$/, "Not a clip name");

/** Where a merc looks, his head turned there over what his clip does with
 * it: into the camera, at another merc, at a point of the stage, or turned
 * by hand from where his clip has it (yaw to his left, pitch up; radians).
 * A head only turns as far as a neck goes, and lets go of what is behind
 * him. */
export const gazeSchema = z.discriminatedUnion("at", [
	z.object({ at: z.literal("camera") }).strict(),
	z.object({ at: z.literal("merc"), id }).strict(),
	z.object({ at: z.literal("point"), point: vec3 }).strict(),
	z
		.object({
			at: z.literal("turn"),
			pitch: z.number().min(-GAZE_PITCH).max(GAZE_PITCH),
			yaw: z.number().min(-GAZE_YAW).max(GAZE_YAW),
		})
		.strict(),
]);

export type SceneGaze = z.infer<typeof gazeSchema>;

export const sceneMercSchema = z
	.object({
		/** Seconds the clip takes to fade in over the stand pose. */
		blend: z.number().min(0).max(5).default(0.3),
		clip: clipName,
		cls: z.enum(TF_CLASSES),
		/** Radians about the upright; 0 faces the front of the stage. */
		facing: z.number().min(-10).max(10).default(0),
		/** Holds the clip at this second of it: a pose, not a clip. */
		freezeAt: z.number().min(0).max(MAX_SCENE_SECONDS).nullable().default(null),
		/** Where he looks; null leaves his head to his clip. */
		gaze: gazeSchema.nullable().default(null),
		/** The weapon slot in the merc's hands. */
		held: z.enum(HELD_ORDER).optional(),
		id,
		loadout: z.array(loadoutItemSchema).max(16).default([]),
		/** Repeats past its end; the clip index's own say when left out. */
		loop: z.boolean().optional(),
		/** Feet on the floor at [x, 0, z]; y lifts the merc. Metres. */
		position: vec3.default([0, 0, 0]),
		speed: z.number().min(0.1).max(4).default(1),
		/** The scene second the clip starts at; the merc stands in his pose
		 * before it. */
		start: z.number().min(0).max(MAX_SCENE_SECONDS).default(0),
		/** Which team's skin he and his items wear. */
		team: z.enum(TEAM_IDS).default("red"),
	})
	.strict();

export type SceneMerc = z.infer<typeof sceneMercSchema>;

/** An item standing in the world on its own, not worn. */
export const scenePropSchema = z
	.object({
		id,
		/** TF2 model path under models/ without .mdl. */
		model: z.string().regex(/^[A-Za-z0-9_./-]{1,200}$/, "Not a model path"),
		paint: z.number().int().min(0).max(0xff_ff_ff).optional(),
		/** Its lowest point on the floor at [x, 0, z]; y lifts it. Metres. */
		position: vec3,
		/** Radians about x, y and z. */
		rotation: vec3.default([0, 0, 0]),
		scale: z.number().min(0.05).max(10).default(1),
	})
	.strict();

export type SceneProp = z.infer<typeof scenePropSchema>;

/** A shot on the camera path: a named shot framed on the cast, or a camera
 * placed by hand. */
export const cameraKeySchema = z
	.object({
		ease: z.enum(["linear", "smooth"]).default("smooth"),
		fov: z.number().min(5).max(120).optional(),
		position: vec3.optional(),
		preset: z.enum(CAMERA_PRESETS).optional(),
		/** The id of the merc a preset frames; the whole cast when left out. */
		subject: id.optional(),
		t: z.number().min(0).max(MAX_SCENE_SECONDS),
		target: vec3.optional(),
		/** Times as close as the shot stands: 2 halves the way to what it
		 * looks at, 0.5 doubles it. 1 when left out. */
		zoom: z.number().min(MIN_ZOOM).max(MAX_ZOOM).optional(),
	})
	.strict()
	.refine(
		(key) => key.preset !== undefined || Boolean(key.position && key.target),
		{
			message: "A camera key needs a preset, or a position and a target",
		}
	);

export type SceneCameraKey = z.infer<typeof cameraKeySchema>;

const PATH_PARTS = /[/?#]/;

/** True for "/assets/x.webp"; false for "//other.site/x", "a/../b", a
 * backslash, or any URL with a scheme (data:, https:). */
export function isSameOriginPath(src: string): boolean {
	return (
		src.startsWith("/") &&
		!src.startsWith("//") &&
		!src.includes("\\") &&
		!src.split(PATH_PARTS).includes("..") &&
		!src.includes(":")
	);
}

/** A picture on the site itself: a path from the site's root, never
 * another site, a way up out of a folder or a data: URL. */
const sameOriginPath = z.string().max(400).refine(isSameOriginPath, {
	message: "Not a path on this site",
});

export const backgroundSchema = z.discriminatedUnion("kind", [
	z.object({ color: hexColorSchema, kind: z.literal("color") }).strict(),
	z
		.object({
			bottom: hexColorSchema,
			kind: z.literal("gradient"),
			top: hexColorSchema,
		})
		.strict(),
	/** A picture behind the scene, cover-fit to every frame's shape. */
	z.object({ kind: z.literal("image"), src: sameOriginPath }).strict(),
	z.object({ kind: z.literal("transparent") }).strict(),
]);

export type SceneBackground = z.infer<typeof backgroundSchema>;

/** Where in a TF2 map the scene stands: the stage's origin is the spot's
 * floor point and the stage's front (+z) its facing. */
export const sceneMapSchema = z.object({ id: mapId, spot: mapId }).strict();

export type SceneMap = z.infer<typeof sceneMapSchema>;

export const sceneSchema = z
	.object({
		background: backgroundSchema.default({
			bottom: "#17120f",
			kind: "gradient",
			top: "#4a3b30",
		}),
		camera: z
			.object({
				path: z.array(cameraKeySchema).min(1).max(MAX_CAMERA_KEYS),
			})
			.strict()
			.refine(
				({ path }) =>
					path.every((key, i) => i === 0 || key.t >= (path[i - 1]?.t ?? 0)),
				{ message: "Camera keys go in time order" }
			),
		duration: z.number().min(0.1).max(MAX_SCENE_SECONDS),
		lighting: z.enum(LIGHT_IDS).default("studio"),
		look: z.enum(LOOK_IDS).default("team"),
		/** The TF2 map the scene stands in, or none (the background only). */
		map: sceneMapSchema.nullable().default(null),
		mercs: z
			.array(sceneMercSchema)
			.min(1)
			.max(MAX_SCENE_MERCS)
			.refine(
				(mercs) => new Set(mercs.map((merc) => merc.id)).size === mercs.length,
				{ message: "Each merc needs its own id" }
			),
		props: z.array(scenePropSchema).max(MAX_SCENE_PROPS).default([]),
		schemaVersion: z.literal(SCENE_SCHEMA_VERSION),
		title: z.string().max(80).default(""),
	})
	.strict()
	.refine(
		({ camera, mercs }) =>
			camera.path.every(
				(key) =>
					key.subject === undefined ||
					mercs.some((merc) => merc.id === key.subject)
			),
		{ message: "A camera key's subject is a merc of the scene" }
	)
	.refine(
		({ mercs }) =>
			mercs.every(
				({ gaze, id: own }) =>
					gaze?.at !== "merc" ||
					(gaze.id !== own && mercs.some((merc) => merc.id === gaze.id))
			),
		{ message: "A merc looks at another merc of the scene" }
	);

/** A scene as it is used: every default filled in. */
export type SceneDoc = z.infer<typeof sceneSchema>;
/** A scene as it may be written: defaults left out. */
export type SceneInput = z.input<typeof sceneSchema>;

/** A scene document from JSON of any version there has been; throws a
 * ZodError naming what is wrong. Version 1 is the only one so far. */
export function parseScene(input: unknown): SceneDoc {
	return sceneSchema.parse(input);
}
