// One merc of a scene: built in his loadout and team skin like on the
// loadout stage, stood at his mark, playing his clip on the scene's clock,
// looking where his gaze says, with his shadow and his unusual effect. He
// can be moved, turned and made to look elsewhere without being built
// again. The scene stage (sfm-stage.ts) moves the clock; an actor only
// answers where he is at a second.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import type { Vec3 } from "./camera";
import { type ClassCatalog, fetchCatalog, outfitFor } from "./catalog";
import { type ClipHold, clipHold, weaponShownAt } from "./clip-weapons";
import type { ClipLibrary, LoadedClip } from "./clips";
import { HELD_MARK, type StageItem } from "./dress";
import { trackFeet } from "./feet";
import { headAim } from "./gaze";
import { HEAD_SAMPLES, toStage, trackHead } from "./head-track";
import { createHeadTurn } from "./head-turn";
import type { StageKit } from "./kit";
import { noInk } from "./look";
import { type BuiltMerc, buildMerc } from "./merc-build";
import { createPoser } from "./poser";
import { blobShadow } from "./room";
import type { SceneGaze, SceneMerc } from "./scene-schema";
import { fetchStances, type Stances } from "./stance";
import type { TeamSkins } from "./team-skins";
import { type ClipTiming, clipAt } from "./timeline";
import { unusualId } from "./unusual-ids";
import { type UnusualHalo, unusualHalo } from "./unusual-sprite";

export interface Actor {
	built: BuiltMerc;
	/** The clip he plays, or null when his class has none of that name (he
	 * then stands in his pose). */
	clip: LoadedClip | null;
	dispose: () => void;
	/** His eyes in stage space as he is posed now; null without a head. */
	eyes: () => Vec3 | null;
	/** The second step of a frame, once every merc is posed: turns his head
	 * by his gaze (`eyesOf` answers where another merc's eyes are) and
	 * faces his effect to `camera`. */
	face: (camera: Three.Camera, eyesOf: (id: string) => Vec3 | null) => void;
	/** Lays his shadow under his feet as he is posed now. `update` does it
	 * for a scene; a stage that poses him itself calls it after each pose.
	 * `strength` is how much of the shadow may show, 1 when left out. */
	ground: (strength?: number) => void;
	/** His mark, turned to face his way; the merc is inside. */
	group: Three.Group;
	/** Where his head goes through his clip (crown and chin points, stage
	 * space, from where he stands now), for a camera to keep it in shot. */
	headPoints: () => Vec3[];
	/** Has him look somewhere else, or nowhere of his own (null), at once. */
	look: (gaze: SceneGaze | null) => void;
	/** The merc as the scene has him now, his latest mark and gaze included. */
	readonly merc: SceneMerc;
	/** Stands him on another mark, facing another way, at once. */
	place: (position: SceneMerc["position"], facing: number) => void;
	/** The first step of a frame: poses him for scene second `now`. */
	update: (now: number) => void;
}

export interface ActorInput {
	base: string;
	classModel: (cls: string) => Promise<GLTF>;
	clips: ClipLibrary;
	kit: StageKit;
	load: (url: string) => Promise<GLTF>;
	merc: SceneMerc;
	/** Where his effect sprites go. */
	scene: Three.Scene;
	shadowTexture: Three.Texture;
	skins: TeamSkins;
}

/** What he wears, which weapon he holds and its stand pose, from his
 * loadout and what his clip plays with (`hold`; null without a clip). A
 * class without its item catalog stands in stock. */
function outfit(
	catalog: ClassCatalog | null,
	merc: SceneMerc,
	hold: ClipHold | null
): { held: string; items: StageItem[]; pose: string } {
	const fallback = merc.held ?? "primary";
	if (!catalog) {
		return { held: fallback, items: [], pose: fallback };
	}
	const slot = hold?.hold;
	const worn = outfitFor(
		catalog,
		merc.loadout,
		slot && slot !== "held"
			? { avoid: hold.avoid, only: hold.only, slot }
			: merc.held
	);
	// A clip with empty hands plays with every held weapon away.
	const items =
		slot === null ? worn.items.filter((item) => !item.held) : worn.items;
	const held = worn.held ?? fallback;
	return { held, items, pose: worn.pose ?? held };
}

/** Where a merc stands on his group and where he looks: his mark, facing
 * and gaze, changed at once. `merc` is the merc as he stands now. */
export function createMark(
	group: Three.Object3D,
	start: SceneMerc
): Pick<Actor, "look" | "merc" | "place"> {
	let merc = start;
	const mark: Pick<Actor, "look" | "merc" | "place"> = {
		look(gaze) {
			merc = { ...merc, gaze };
		},
		get merc() {
			return merc;
		},
		place(position, facing) {
			merc = { ...merc, facing, position };
			group.position.set(...position);
			group.rotation.y = facing;
		},
	};
	mark.place(start.position, start.facing);
	return mark;
}

export async function createActor(input: ActorInput): Promise<Actor> {
	const { kit, merc } = input;
	const { THREE } = kit;
	const [gltf, stances, catalog, loaded, skin] = await Promise.all([
		input.classModel(merc.cls),
		fetchStances(input.base, merc.cls).catch((): Stances | null => null),
		fetchCatalog(input.base, merc.cls).catch((): ClassCatalog | null => null),
		input.clips.clip(merc.cls, merc.clip),
		input.skins.skin(merc.team),
	]);
	// The weapon his clip plays with, as in TF2; his own without a clip.
	const hold = loaded ? clipHold(merc.cls, loaded.info.name) : null;
	const worn = outfit(catalog, merc, hold);
	const built = await buildMerc({
		base: input.base,
		gltf,
		items: worn.items,
		kit,
		load: input.load,
		pose: worn.pose,
		reducedMotion: false,
		skin,
		stances,
	});
	const group = new THREE.Group();
	group.name = merc.id;
	group.add(built.root);
	const mark = createMark(group, merc);

	const shadow = blobShadow(THREE, input.shadowTexture);
	noInk(shadow.mesh.material);
	shadow.mesh.scale.set(built.foot * 1.1, built.foot * 0.7, 1);
	shadow.mesh.position.y = 0.002;
	group.add(shadow.mesh);
	const feet = trackFeet(THREE, {
		height: built.height,
		root: built.root,
		space: group,
	});

	function ground(strength = 1) {
		const spot = feet();
		if (spot) {
			shadow.mesh.position.x = spot.x;
			shadow.mesh.position.z = spot.z;
			shadow.mesh.scale.set(spot.across, spot.deep, 1);
		}
		const shown = strength * (spot?.strength ?? 1);
		shadow.mesh.material.opacity = shown;
		shadow.mesh.visible = shown > 0;
	}

	// The first effect drawn here; his items may have others that aren't.
	const effectId = unusualId(
		merc.loadout.find((item) => unusualId(item.unusual))?.unusual
	);
	const halo: UnusualHalo | null =
		effectId && built.head
			? unusualHalo(THREE, effectId, built.head, built.height, input.scene)
			: null;

	// The weapon in his hands, shown and hidden where his clip's TF2 events
	// put it away (the Halloween taunt, Scout's pistol taunt).
	const hidden = hold?.hidden ?? [];
	const heldMeshes =
		hidden.length > 0
			? built.root.children.filter((child) => child.userData[HELD_MARK])
			: [];

	const poser = createPoser(THREE, built.root);
	const head = built.gaze ? createHeadTurn(THREE, built.gaze) : null;
	const eye = new THREE.Vector3();
	/** The scene second he was last posed for. */
	let posed = 0;
	const timing: ClipTiming = {
		blend: merc.blend,
		freezeAt: merc.freezeAt,
		loop: merc.loop ?? loaded?.info.loop ?? true,
		speed: merc.speed,
		start: merc.start,
	};

	function update(now: number) {
		posed = now;
		// Last frame's look comes off, so his clip poses a clean head.
		head?.release();
		const clip = loaded?.clip;
		const at = clip ? clipAt(timing, clip.duration, now) : null;
		if (!at || at.weight < 1) {
			// Breathing in his stand pose, under a clip still fading in.
			built.animate(0, now);
		}
		poser.pose(clip && at ? [{ clip, ...at }] : []);
		if (heldMeshes.length > 0) {
			const shown = weaponShownAt(
				hidden,
				clip && at && clip.duration > 0 ? at.time / clip.duration : 0
			);
			for (const mesh of heldMeshes) {
				mesh.visible = shown;
			}
		}
		ground();
	}

	/** His head through his clip, in his group's space: measured once, the
	 * first time a camera asks, then put back in the pose of the frame. */
	let headTrack: Vec3[] | null = null;
	function headPoints(): Vec3[] {
		if (!built.head) {
			return [];
		}
		if (!headTrack) {
			const clip = loaded?.clip;
			headTrack = trackHead(THREE, {
				head: built.head,
				height: built.height,
				poseAt(share) {
					head?.release();
					if (clip) {
						poser.pose([{ clip, time: share * clip.duration, weight: 1 }]);
					} else {
						built.animate(0, posed);
					}
				},
				samples: clip ? HEAD_SAMPLES : 1,
				space: group,
			});
			update(posed);
		}
		return toStage(THREE, group, headTrack);
	}

	return {
		built,
		clip: loaded,
		dispose() {
			poser.dispose();
			halo?.dispose();
			shadow.dispose();
			group.removeFromParent();
			built.release();
		},
		eyes: () => head?.eyes() ?? null,
		face(camera, eyesOf) {
			const { gaze } = mark.merc;
			if (gaze && head) {
				const from = camera.getWorldPosition(eye);
				const turn = headAim(gaze, head.frame(), {
					camera: [from.x, from.y, from.z],
					eyesOf,
				});
				if (turn && turn.weight > 0) {
					head.turn(turn.aim, turn.weight);
				}
			}
			halo?.update(posed, camera);
		},
		ground,
		group,
		headPoints,
		look: mark.look,
		get merc() {
			return mark.merc;
		},
		place: mark.place,
		update,
	};
}
