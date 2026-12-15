// Builds one merc: the class model cloned, dressed in its items, posed in a
// TF2 stand pose (or playing a clip), with its feet on the floor. No camera
// and no renderer here, so any stage (one merc, a lineup) can use it.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import {
	type Dressed,
	HELD_MARK,
	ITEM_MARK,
	noteRestPose,
	putOn,
	type StageItem,
} from "./dress";
import { type GazeRig, measureGazeRig } from "./head-turn";
import type { StageKit } from "./kit";
import { tameMetal } from "./materials";
import {
	applyStance,
	type Breath,
	breathing,
	type Stances,
	stanceFor,
} from "./stance";
import type { TeamSkin } from "./team-skins";
import { drawnBounds, eachBone, eachMesh } from "./tree";

/** A clip of the class model, or a stand pose by weapon slot (primary,
 * secondary, melee, item1, pda, building...). A slot the class has no pose
 * for plays the idle clip with the held weapon put away. */
export type MercPose = "idle" | "proud" | (string & {});

const CLIPS = new Set(["idle", "proud"]);

export interface BuiltMerc {
	/** Steps the clip or the breathing; seconds since the stage started. */
	animate: (delta: number, seconds: number) => void;
	/** How far apart the feet stand, in model units, for the shadow. */
	foot: number;
	/** The bones that turn his head to look somewhere; null without a head. */
	gaze: GazeRig | null;
	head: Three.Object3D | null;
	/** Body bounds in model units, items left out: for scale and framing. */
	height: number;
	/** Poses again, then stands the feet back on the floor. */
	pose: (pose: MercPose) => void;
	release: () => void;
	/** The class model, feet at its parent's origin. */
	root: Three.Object3D;
	/** The widest the merc gets as it turns, items in, in model units. */
	width: number;
}

interface BuildInput {
	base: string;
	gltf: GLTF;
	items: readonly StageItem[];
	kit: StageKit;
	load: (url: string) => Promise<GLTF>;
	pose: MercPose;
	reducedMotion: boolean;
	/** The team's skin for the body and items; null for RED. */
	skin: TeamSkin | null;
	stances: Stances | null;
}

/** Each bone's local pose as loaded, to undo a stance or a clip. */
function noteBones(root: Three.Object3D) {
	const bones: {
		bone: Three.Bone;
		position: Three.Vector3;
		quaternion: Three.Quaternion;
	}[] = [];
	eachBone(root, (bone) => {
		bones.push({
			bone,
			position: bone.position.clone(),
			quaternion: bone.quaternion.clone(),
		});
	});
	return () => {
		for (const { bone, position, quaternion } of bones) {
			bone.position.copy(position);
			bone.quaternion.copy(quaternion);
		}
	};
}

/** Shows or puts away the weapon in the merc's hands. */
function showHeld(root: Three.Object3D, show: boolean) {
	eachMesh(root, (mesh) => {
		if (mesh.userData[HELD_MARK]) {
			mesh.visible = show;
		}
	});
}

/** Bounds of the body as posed now, and of everything shown. */
function posedBounds(THREE: typeof Three, root: Three.Object3D) {
	root.updateMatrixWorld(true);
	const body = new THREE.Box3();
	const all = new THREE.Box3();
	eachMesh(root, (mesh) => {
		const box = drawnBounds(THREE, mesh);
		// Body groups an item hides still count, so the merc stands at his
		// own height whatever he wears.
		if (!mesh.userData[ITEM_MARK]) {
			body.union(box);
		}
		if (mesh.visible) {
			all.union(box);
		}
	});
	if (body.isEmpty()) {
		body.setFromObject(root);
	}
	return { all: all.isEmpty() ? body : all, body };
}

export async function buildMerc(input: BuildInput): Promise<BuiltMerc> {
	const { THREE, cloneSkinned } = input.kit;
	const { gltf, reducedMotion, stances } = input;
	// The clone shares the loaded model's geometry and materials: those are
	// freed once, by the stage. What putOn adds is the clone's own.
	const root = cloneSkinned(gltf.scene);
	noteRestPose(root);
	// Still at rest here, facing front with his head straight.
	const gaze = measureGazeRig(THREE, root);
	const restore = noteBones(root);
	// The body's team skin first: putOn's items have materials of their own.
	await input.skin?.wearBody(root);
	const dressed: Dressed = await putOn(
		THREE,
		input.load,
		input.base,
		root,
		input.items,
		input.skin
	);
	tameMetal(root);

	let mixer: Three.AnimationMixer | null = null;
	let breath: Breath | null = null;
	const merc: BuiltMerc = {
		animate(delta, seconds) {
			if (reducedMotion) {
				return;
			}
			mixer?.update(delta);
			breath?.step(seconds);
		},
		foot: 0,
		gaze,
		head: root.getObjectByName("bip_head") ?? null,
		height: 0,
		pose(pose) {
			mixer?.stopAllAction();
			mixer = null;
			breath = null;
			restore();
			const clipPose = CLIPS.has(pose);
			const stance =
				clipPose || !stances ? undefined : stanceFor(stances, pose);
			// A weapon slot with no stand pose of its own (the poses failed to
			// load, or the class has none for it): the merc plays his idle
			// with the weapon put away, never holding it in another slot's
			// pose. A clip asked for by name keeps what he holds.
			showHeld(root, clipPose || stance !== undefined);
			if (stance) {
				breath = breathing(THREE, applyStance(root, stance));
			} else {
				const clip =
					gltf.animations.find((entry) => entry.name === pose) ??
					gltf.animations.find((entry) => entry.name === "idle") ??
					gltf.animations[0];
				if (clip) {
					mixer = new THREE.AnimationMixer(root);
					const action = mixer.clipAction(clip).play();
					action.time = reducedMotion ? 0 : Math.random() * clip.duration;
					mixer.update(0);
				}
			}
			stand();
		},
		release() {
			mixer?.stopAllAction();
			root.removeFromParent();
			dressed.undress();
		},
		root,
		width: 0,
	};

	/** Feet on the floor, stood by the hips: a Heavy's arms reach out to
	 * the gun, but his feet stay under him. */
	function stand() {
		// Measured on its own, so the stage's turn and scale stay out of it.
		const { parent } = root;
		parent?.remove(root);
		root.position.set(0, 0, 0);
		const { all, body } = posedBounds(THREE, root);
		const feet = Math.min(all.min.y, body.min.y);
		const center = body.getCenter(new THREE.Vector3());
		const hips = root.getObjectByName("bip_pelvis");
		if (hips) {
			const at = hips.getWorldPosition(new THREE.Vector3());
			center.x = at.x;
			center.z = at.z;
		}
		root.position.set(-center.x, -feet, -center.z);
		parent?.add(root);
		const size = body.getSize(new THREE.Vector3());
		const reach = all.getSize(new THREE.Vector3());
		merc.height = body.max.y - feet;
		merc.width = Math.hypot(reach.x, reach.z);
		merc.foot = Math.max(size.x, size.z, size.y * 0.32);
	}

	merc.pose(input.pose);
	return merc;
}
