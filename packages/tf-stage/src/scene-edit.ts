// Editing a scene document by hand: add a merc on a free mark, take one
// away, move or turn him, say where he looks, change his class, loadout,
// held weapon, clip, pose or team, set the camera path, put a shot where
// the camera was moved to or zoom it, stand the scene in a map.
// Plain data in and out, no three.js, so a screen can keep the scene in its
// own state and hand it to the stage. Each answers a new, valid document
// (every default filled in); the one given is left as it was.

import type { TfClass } from "@hype/tf-equipped";

import type { Shot, Vec3 } from "./camera";
import type { HeldSlot } from "./classes";
import { GAZE_PITCH, GAZE_YAW } from "./gaze";
import type {
	LoadoutItem,
	SceneDoc,
	SceneGaze,
	SceneInput,
	SceneMap,
	SceneMerc,
} from "./scene-schema";
import {
	MAX_SCENE_MERCS,
	MAX_ZOOM,
	MIN_ZOOM,
	parseScene,
	STAGE_EXTENT,
} from "./scene-schema";
import type { TeamId } from "./team";

/** How far apart a new merc stands from everyone, in metres. */
export const MARK_SPACING = 1.1;
/** How many rings of marks a new merc is looked for on. */
const RINGS = 4;
/** A clip every class has: the class model's own idle. */
const DEFAULT_CLIP = "idle";

export interface NewMerc {
	/** The clip he plays; the class's idle when left out. */
	clip?: string;
	cls: TfClass;
	/** RED when left out. */
	team?: TeamId;
}

/** An id for a new merc of this class that no merc of the scene has:
 * "heavy", then "heavy-2", "heavy-3"... */
export function nextMercId(
	doc: { mercs: readonly { id: string }[] },
	cls: TfClass
): string {
	const taken = new Set(doc.mercs.map((merc) => merc.id));
	if (!taken.has(cls)) {
		return cls;
	}
	let n = 2;
	while (taken.has(`${cls}-${n}`)) {
		n += 1;
	}
	return `${cls}-${n}`;
}

/** Where the camera looks: the first key's subject merc, or the cast's
 * middle when the first key frames everyone. */
function subjectMark(scene: SceneDoc): [number, number] {
	const subject = scene.camera.path[0]?.subject;
	const one = scene.mercs.find((merc) => merc.id === subject);
	const marks = one ? [one] : scene.mercs;
	let x = 0;
	let z = 0;
	for (const merc of marks) {
		x += merc.position[0];
		z += merc.position[2];
	}
	return [x / marks.length, z / marks.length];
}

/**
 * Free marks in front of the subject: the subject's own spot, then rings
 * of MARK_SPACING, 2 x MARK_SPACING... around it, each over the front half
 * circle (towards +z, where the camera stands): straight in front first,
 * then out to either side, MARK_SPACING apart along the arc.
 */
export function frontMarks(center: [number, number]): [number, number][] {
	const marks: [number, number][] = [center];
	for (let ring = 1; ring <= RINGS; ring += 1) {
		const radius = ring * MARK_SPACING;
		const step = MARK_SPACING / radius;
		const angles = [0];
		for (let angle = step; angle <= Math.PI / 2 + 1e-9; angle += step) {
			angles.push(angle, -angle);
		}
		for (const angle of angles) {
			marks.push([
				center[0] + Math.sin(angle) * radius,
				center[1] + Math.cos(angle) * radius,
			]);
		}
	}
	return marks;
}

function isFree(mark: [number, number], mercs: readonly SceneMerc[]) {
	return mercs.every(
		(merc) =>
			Math.hypot(merc.position[0] - mark[0], merc.position[2] - mark[1]) >=
			MARK_SPACING - 1e-6
	);
}

function round(value: number): number {
	return Math.round(value * 1000) / 1000;
}

/** A merc of this class added on the first free mark in front of the
 * camera's subject, facing the front. Throws when the scene is full. */
export function addMerc(doc: SceneInput, merc: NewMerc): SceneDoc {
	const scene = parseScene(doc);
	if (scene.mercs.length >= MAX_SCENE_MERCS) {
		throw new RangeError(`A scene has at most ${MAX_SCENE_MERCS} mercs`);
	}
	const marks = frontMarks(subjectMark(scene));
	const mark =
		marks.find((candidate) => isFree(candidate, scene.mercs)) ??
		(marks.at(-1) as [number, number]);
	return parseScene({
		...scene,
		mercs: [
			...scene.mercs,
			{
				clip: merc.clip ?? DEFAULT_CLIP,
				cls: merc.cls,
				id: nextMercId(scene, merc.cls),
				position: [round(mark[0]), 0, round(mark[1])],
				team: merc.team ?? "red",
			},
		],
	});
}

function needMerc(scene: SceneDoc, id: string): SceneMerc {
	const merc = scene.mercs.find((entry) => entry.id === id);
	if (!merc) {
		throw new Error(`The scene has no merc "${id}"`);
	}
	return merc;
}

/** The scene with one merc changed by `change`. */
function withMerc(
	doc: SceneInput,
	id: string,
	change: (merc: SceneMerc) => SceneMerc
): SceneDoc {
	const scene = parseScene(doc);
	needMerc(scene, id);
	return parseScene({
		...scene,
		mercs: scene.mercs.map((merc) => (merc.id === id ? change(merc) : merc)),
	});
}

/** The scene without that merc. Camera keys that framed him frame the
 * whole cast instead. A scene keeps at least one merc: taking away the last
 * one answers the scene as it was. */
export function removeMerc(doc: SceneInput, id: string): SceneDoc {
	const scene = parseScene(doc);
	needMerc(scene, id);
	if (scene.mercs.length === 1) {
		return scene;
	}
	return parseScene({
		...scene,
		camera: {
			path: scene.camera.path.map(({ subject, ...key }) =>
				subject === id ? key : { ...key, subject }
			),
		},
		mercs: scene.mercs
			.filter((merc) => merc.id !== id)
			.map((merc) =>
				merc.gaze?.at === "merc" && merc.gaze.id === id
					? { ...merc, gaze: null }
					: merc
			),
	});
}

function clamp(value: number, limit: number): number {
	return Math.min(limit, Math.max(-limit, value));
}

/** A point kept on the stage, to the millimetre. */
function onStage(point: Vec3): [number, number, number] {
	return [
		round(clamp(point[0], STAGE_EXTENT)),
		round(clamp(point[1], STAGE_EXTENT)),
		round(clamp(point[2], STAGE_EXTENT)),
	];
}

/** A turn as radians in (-pi, pi]. */
export function normalizeFacing(facing: number): number {
	const turned = facing % (2 * Math.PI);
	if (turned > Math.PI) {
		return turned - 2 * Math.PI;
	}
	return turned <= -Math.PI ? turned + 2 * Math.PI : turned;
}

/** That merc moved (kept on the stage) and turned. */
export function placeMerc(
	doc: SceneInput,
	id: string,
	place: { facing?: number; position?: readonly [number, number, number] }
): SceneDoc {
	return withMerc(doc, id, (merc) => ({
		...merc,
		facing:
			place.facing === undefined
				? merc.facing
				: round(normalizeFacing(place.facing)),
		position: place.position ? onStage(place.position) : merc.position,
	}));
}

/** That merc looking somewhere (into the camera, at another merc, at a
 * point kept on the stage, his head turned by hand as far as a neck goes),
 * or his head left to his clip (null). Throws when he is to look at
 * himself or at a merc the scene does not have. */
export function setMercGaze(
	doc: SceneInput,
	id: string,
	gaze: SceneGaze | null
): SceneDoc {
	let kept = gaze;
	if (gaze?.at === "point") {
		kept = { at: "point", point: onStage(gaze.point) };
	} else if (gaze?.at === "turn") {
		kept = {
			at: "turn",
			pitch: round(clamp(gaze.pitch, GAZE_PITCH)),
			yaw: round(clamp(gaze.yaw, GAZE_YAW)),
		};
	}
	return withMerc(doc, id, (merc) => ({ ...merc, gaze: kept }));
}

/** That merc playing another clip. */
export function setMercClip(
	doc: SceneInput,
	id: string,
	clip: string
): SceneDoc {
	return withMerc(doc, id, (merc) => ({ ...merc, clip }));
}

/** That merc on another team. */
export function setMercTeam(
	doc: SceneInput,
	id: string,
	team: TeamId
): SceneDoc {
	return withMerc(doc, id, (merc) => ({ ...merc, team }));
}

/** That merc holding his clip still at this second of it (a pose), or
 * playing it (null). */
export function setMercPose(
	doc: SceneInput,
	id: string,
	freezeAt: number | null
): SceneDoc {
	return withMerc(doc, id, (merc) => ({
		...merc,
		freezeAt: freezeAt === null ? null : round(Math.max(0, freezeAt)),
	}));
}

/** That merc wearing these items; empty weapon slots are stock. */
export function setMercLoadout(
	doc: SceneInput,
	id: string,
	loadout: readonly LoadoutItem[]
): SceneDoc {
	return withMerc(doc, id, (merc) => ({ ...merc, loadout: [...loadout] }));
}

/** That merc with this weapon slot in his hands, or the loadout's own pick
 * (null). */
export function setMercHeld(
	doc: SceneInput,
	id: string,
	held: HeldSlot | null
): SceneDoc {
	return withMerc(doc, id, ({ held: _held, ...merc }) =>
		held === null ? merc : { ...merc, held }
	);
}

/**
 * That merc as another class: an id of the new class, in stock, on the
 * class's idle, playing it. His mark, team and timing stay; camera keys
 * that framed him frame him under his new id.
 */
export function setMercClass(
	doc: SceneInput,
	id: string,
	cls: TfClass
): SceneDoc {
	const scene = parseScene(doc);
	const merc = needMerc(scene, id);
	if (merc.cls === cls) {
		return scene;
	}
	const others = scene.mercs.filter((entry) => entry.id !== id);
	const renamed = nextMercId({ mercs: others }, cls);
	// The held weapon and loop were the old class's and the old clip's.
	const { held: _held, loop: _loop, ...kept } = merc;
	return parseScene({
		...scene,
		camera: {
			path: scene.camera.path.map((key) =>
				key.subject === id ? { ...key, subject: renamed } : key
			),
		},
		mercs: scene.mercs.map((entry) => {
			if (entry.id === id) {
				return {
					...kept,
					clip: DEFAULT_CLIP,
					cls,
					freezeAt: null,
					id: renamed,
					loadout: [],
				};
			}
			// Whoever looked at him looks at him under his new id.
			return entry.gaze?.at === "merc" && entry.gaze.id === id
				? { ...entry, gaze: { at: "merc" as const, id: renamed } }
				: entry;
		}),
	});
}

/** The scene with another camera path; subjects must be mercs of it. */
export function setCameraPath(
	doc: SceneInput,
	path: SceneInput["camera"]["path"]
): SceneDoc {
	return parseScene({ ...parseScene(doc), camera: { path } });
}

/** The key of the camera path a change is for. */
function needKey(scene: SceneDoc, index: number) {
	const key = scene.camera.path[index];
	if (!key) {
		throw new RangeError(`The camera path has no shot ${index}`);
	}
	return key;
}

/**
 * The scene with one shot of its camera path (the first when `index` is
 * left out) where the camera was put by hand: it keeps its second and its
 * easing, and no longer frames the cast by a preset. Kept on the stage, to
 * the millimetre.
 */
export function setShot(doc: SceneInput, shot: Shot, index = 0): SceneDoc {
	const scene = parseScene(doc);
	const { ease, t } = needKey(scene, index);
	const placed = {
		ease,
		fov: round(Math.min(120, Math.max(5, shot.fov))),
		position: onStage(shot.position),
		t,
		target: onStage(shot.target),
	};
	return parseScene({
		...scene,
		camera: {
			path: scene.camera.path.map((key, i) => (i === index ? placed : key)),
		},
	});
}

/** The scene with one shot of its camera path `zoom` times as close as it
 * stands (2 halves the way to what it looks at); 1 is the shot as framed.
 * Kept between MIN_ZOOM and MAX_ZOOM. */
export function zoomShot(doc: SceneInput, zoom: number, index = 0): SceneDoc {
	const scene = parseScene(doc);
	const { zoom: _zoom, ...key } = needKey(scene, index);
	const kept = round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)));
	const zoomedKey = kept === 1 ? key : { ...key, zoom: kept };
	return parseScene({
		...scene,
		camera: {
			path: scene.camera.path.map((entry, i) =>
				i === index ? zoomedKey : entry
			),
		},
	});
}

/** The scene standing in a map at a spot, or in no map. Mercs keep their
 * marks: they are relative to the spot. */
export function setMap(doc: SceneInput, map: SceneMap | null): SceneDoc {
	return parseScene({ ...parseScene(doc), map });
}
