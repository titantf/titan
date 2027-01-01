// A scene's cast and set: every merc built and every prop placed, with a
// note of what did not go as written. A merc or prop that fails is left out
// and noted; the scene still plays with the rest.
//
// Casting again is incremental: a merc whose look and timing are as before
// keeps his built actor and only takes his new mark, facing and gaze, a prop as
// before stays where it is; only new or changed ones are built, and the ones
// the scene no longer has are handed back to be taken off.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { type Actor, type ActorInput, createActor } from "./actor";
import type { Focus } from "./camera";
import type { ClipLibrary } from "./clips";
import type { StageKit } from "./kit";
import { type PlacedProp, placeProp } from "./props";
import type { SceneDoc, SceneMerc, SceneProp } from "./scene-schema";
import type { TeamSkins } from "./team-skins";

/** Anything on the stage: a merc or a prop. */
export interface CastMember {
	dispose: () => void;
	group: Three.Object3D;
}

export interface Cast {
	actors: Actor[];
	/** Takes everyone off the stage and frees them. */
	dispose: () => void;
	/** Every merc and prop, for the look to dress. */
	groups: Three.Object3D[];
	problems: string[];
	props: KeptProp[];
}

/** A placed prop and what it was placed from, to know it again. */
export interface KeptProp extends PlacedProp {
	key: string;
}

export interface CastInput {
	base: string;
	/** Builds one merc; createActor unless a test counts the builds. */
	build?: (input: ActorInput) => Promise<Actor>;
	classModel: (cls: string) => Promise<GLTF>;
	clips: ClipLibrary;
	kit: StageKit;
	load: (url: string) => Promise<GLTF>;
	scene: Three.Scene;
	shadowTexture: Three.Texture;
	skins: TeamSkins;
}

/** A cast built from a scene: the cast, what is new on the stage, and what
 * the earlier cast had that this one does not (to take off and free). */
export interface CastChange {
	added: CastMember[];
	cast: Cast;
	dropped: CastMember[];
}

/** How far apart the cast stands at least, for framing one merc. */
const MIN_CAST_WIDTH = 1.2;

/** The cast's middle, height and spread, for the camera's presets, and
 * where their heads go as they play, for the camera to keep in shot. */
export function castFocus(actors: readonly Actor[]): Focus {
	const xs = actors.map((actor) => actor.merc.position[0]);
	const zs = actors.map((actor) => actor.merc.position[2]);
	const spread = (values: number[]) =>
		Math.max(...values) - Math.min(...values);
	const mean = (values: number[]) =>
		values.reduce((sum, value) => sum + value, 0) / values.length;
	return {
		center: [mean(xs), 0, mean(zs)],
		head: actors.flatMap((actor) => actor.headPoints()),
		height: Math.max(...actors.map((actor) => actor.built.height)),
		width: Math.max(MIN_CAST_WIDTH, Math.hypot(spread(xs), spread(zs)) + 1),
	};
}

/** What makes a merc's actor: everything but where he stands, faces and
 * looks. */
export function actorKey(merc: SceneMerc): string {
	const { facing: _facing, gaze: _gaze, position: _position, ...look } = merc;
	// The keys are put in order by hand: a list of keys given to stringify
	// would also drop every field of the items he wears.
	return JSON.stringify(
		Object.fromEntries(
			Object.entries(look).sort(([a], [b]) => a.localeCompare(b))
		)
	);
}

function propKey(prop: SceneProp): string {
	return JSON.stringify(prop, Object.keys(prop).sort());
}

/** Builds the mercs the earlier cast does not have as they are now. */
async function castMercs(
	input: CastInput,
	doc: SceneDoc,
	earlier: readonly Actor[],
	problems: string[]
) {
	const build = input.build ?? createActor;
	const kept = new Map(earlier.map((actor) => [actorKey(actor.merc), actor]));
	const settled = await Promise.allSettled(
		doc.mercs.map(async (merc) => {
			const actor = kept.get(actorKey(merc));
			if (actor) {
				kept.delete(actorKey(merc));
				actor.place(merc.position, merc.facing);
				actor.look(merc.gaze);
				return { actor, fresh: false };
			}
			return { actor: await build({ ...input, merc }), fresh: true };
		})
	);
	const actors: Actor[] = [];
	const added: Actor[] = [];
	for (const [index, result] of settled.entries()) {
		if (result.status === "fulfilled") {
			actors.push(result.value.actor);
			if (result.value.fresh) {
				added.push(result.value.actor);
			}
		} else {
			problems.push(
				`${doc.mercs[index]?.id ?? index}: could not be built (${String(result.reason)})`
			);
		}
	}
	return { actors, added, dropped: [...kept.values()] };
}

/** Places the props the earlier cast does not have. */
async function castProps(
	input: CastInput,
	doc: SceneDoc,
	earlier: readonly KeptProp[],
	problems: string[]
) {
	const kept = new Map(earlier.map((prop) => [prop.key, prop]));
	const placed = await Promise.all(
		doc.props.map(async (prop): Promise<[KeptProp, boolean] | null> => {
			const key = propKey(prop);
			const found = kept.get(key);
			if (found) {
				kept.delete(key);
				return [found, false];
			}
			try {
				const fresh = await placeProp(input.kit, input.load, input.base, prop);
				return [{ ...fresh, key }, true];
			} catch {
				problems.push(`Prop ${prop.id}: ${prop.model} did not load`);
				return null;
			}
		})
	);
	const props = placed.filter((entry) => entry !== null);
	return {
		added: props.filter(([, fresh]) => fresh).map(([prop]) => prop),
		dropped: [...kept.values()],
		props: props.map(([prop]) => prop),
	};
}

/** Builds the scene's mercs and props, keeping what `earlier` already has
 * as it is; throws if not one merc could be built (the earlier cast then
 * stays as it was). */
export async function buildCast(
	input: CastInput,
	doc: SceneDoc,
	earlier: Cast | null = null
): Promise<CastChange> {
	const problems: string[] = [];
	const [mercs, set] = await Promise.all([
		castMercs(input, doc, earlier?.actors ?? [], problems),
		castProps(input, doc, earlier?.props ?? [], problems),
	]);
	const { actors } = mercs;
	const added: CastMember[] = [...mercs.added, ...set.added];
	if (actors.length === 0) {
		for (const member of added) {
			member.dispose();
		}
		throw new Error(`No merc could be built: ${problems.join("; ")}`);
	}
	for (const actor of actors) {
		if (!actor.clip) {
			problems.push(
				`${actor.merc.id}: the ${actor.merc.cls} has no clip "${actor.merc.clip}", so he stands`
			);
		}
	}
	const members: CastMember[] = [...actors, ...set.props];
	return {
		added,
		cast: {
			actors,
			dispose() {
				for (const member of members) {
					member.dispose();
				}
			},
			groups: members.map((member) => member.group),
			problems,
			props: set.props,
		},
		dropped: [...mercs.dropped, ...set.dropped],
	};
}
