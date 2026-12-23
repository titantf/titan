// Builds one merc: the class model cloned, dressed in its items, posed in a
// TF2 stand pose (or playing a clip), with its feet on the floor. No camera
// and no renderer here, so any stage (one merc, a lineup) can use it.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Vec3 } from "./camera";
import {
	type Dressed,
	HELD_MARK,
	ITEM_MARK,
	noteRestPose,
	putOn,
	type StageItem,
} from "./dress";
import { footBones } from "./feet";
import { dropFlyaways } from "./flyaways";
import { type GazeRig, measureGazeRig } from "./head-turn";
import type { StageKit } from "./kit";
import { tameMetal } from "./materials";
import { type FloorSpot, floorSpot, soleReach } from "./merc-frame";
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

/** A clip he plays instead of standing in a pose. */
export interface MercAct {
	/** Whether TF2 shows the weapon in his hands in it. */
	armed: boolean;
	clip: Three.AnimationClip;
	/** Holds this moment of it, 0 to 1 of its length; plays it when left
	 * out. */
	hold?: number;
}

export interface BuiltMerc {
	/** Steps the clip or the breathing; seconds since the stage started. */
	animate: (delta: number, seconds: number) => void;
	/** Where his feet stand, in model units from under his hips, for the
	 * shadow (floorSpot); null when the model has no foot bones. */
	floor: FloorSpot | null;
	/** How far apart the feet stand, in model units: the shadow's size when
	 * there is no floor spot, and his size on the floor for picking. */
	foot: number;
	/** The bones that turn his head to look somewhere; null without a head. */
	gaze: GazeRig | null;
	head: Three.Object3D | null;
	/** Body bounds in model units, items left out: for scale and framing. */
	height: number;
	/** Poses again, or plays `act`, then stands the feet back on the floor. */
	pose: (pose: MercPose, act?: MercAct | null) => void;
	release: () => void;
	/** The class model, feet at its parent's origin. */
	root: Three.Object3D;
	/** How far his soles reach from under his hips, any way he turns, in
	 * model units (soleReach); null when the model has no foot bones. */
	soles: number | null;
	/** The widest the merc gets as it turns, items in, in model units. */
	width: number;
}

interface BuildInput {
	/** Plays this in place of the pose. */
	act?: MercAct | null;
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

/** Bounds of the body as posed now, of everything shown, and of what he
 * stands on: everything shown but the weapon in his hands, which may dip
 * below his soles without lifting him off the floor. */
function posedBounds(THREE: typeof Three, root: Three.Object3D) {
	root.updateMatrixWorld(true);
	const body = new THREE.Box3();
	const all = new THREE.Box3();
	const worn = new THREE.Box3();
	eachMesh(root, (mesh) => {
		const box = drawnBounds(THREE, mesh);
		// Body groups an item hides still count, so the merc stands at his
		// own height whatever he wears.
		if (!mesh.userData[ITEM_MARK]) {
			body.union(box);
		}
		if (mesh.visible) {
			all.union(box);
			if (!mesh.userData[HELD_MARK]) {
				worn.union(box);
			}
		}
	});
	if (body.isEmpty()) {
		body.setFromObject(root);
	}
	return {
		all: all.isEmpty() ? body : all,
		body,
		worn: worn.isEmpty() ? body : worn,
	};
}

/** Where his foot and toe bones are, in root's own space (root has no
 * parent while he is measured). */
function footSpots(THREE: typeof Three, root: Three.Object3D): Vec3[] {
	root.updateMatrixWorld(true);
	const at = new THREE.Vector3();
	return footBones(root).map((bone): Vec3 => {
		bone.getWorldPosition(at);
		return [at.x, at.y, at.z];
	});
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
		floor: null,
		foot: 0,
		gaze,
		head: root.getObjectByName("bip_head") ?? null,
		height: 0,
		soles: null,
		pose(pose, act) {
			mixer?.stopAllAction();
			mixer = null;
			breath = null;
			restore();
			if (act) {
				const { armed, clip, hold } = act;
				showHeld(root, armed);
				play(clip, (hold ?? 0) * clip.duration, hold !== undefined);
				stand(true);
				return;
			}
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
					play(clip, reducedMotion ? 0 : Math.random() * clip.duration);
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

	/** Starts a clip at a second of it; `still` keeps it there. */
	function play(clip: Three.AnimationClip, at: number, still = false) {
		mixer = new THREE.AnimationMixer(root);
		const action = mixer.clipAction(dropFlyaways(clip, root)).play();
		action.time = at;
		action.paused = still;
		mixer.update(0);
	}

	/** Feet on the floor, stood by the hips: a Heavy's arms reach out to
	 * the gun, but his feet stay under him. In an act a leg can kick far out
	 * to one side, so `wide` takes the far side for both. */
	function stand(wide = false) {
		// Measured on its own, so the stage's turn and scale stay out of it.
		const { parent } = root;
		parent?.remove(root);
		root.position.set(0, 0, 0);
		const { all, body, worn } = posedBounds(THREE, root);
		// His soles (or a worn item's, a boot) on the floor, not a weapon.
		const feet = Math.min(worn.min.y, body.min.y);
		const center = body.getCenter(new THREE.Vector3());
		const hips = root.getObjectByName("bip_pelvis");
		if (hips) {
			const at = hips.getWorldPosition(new THREE.Vector3());
			center.x = at.x;
			center.z = at.z;
		}
		root.position.set(-center.x, -feet, -center.z);
		const height = body.max.y - feet;
		const bones = footSpots(THREE, root);
		merc.floor = floorSpot(bones, height);
		merc.soles = soleReach(bones, height);
		parent?.add(root);
		const size = body.getSize(new THREE.Vector3());
		const reach = all.getSize(new THREE.Vector3());
		merc.height = height;
		merc.width = Math.hypot(reach.x, reach.z);
		if (wide) {
			const x = Math.max(center.x - all.min.x, all.max.x - center.x);
			const z = Math.max(center.z - all.min.z, all.max.z - center.z);
			merc.width = 2 * Math.hypot(x, z);
		}
		merc.foot = Math.max(size.x, size.z, size.y * 0.32);
	}

	merc.pose(input.pose, input.act);
	return merc;
}
