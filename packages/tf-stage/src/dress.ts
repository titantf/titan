// Dresses a class model in TF2 items: hats, miscs and weapons, each loaded
// from its own small GLB and bound to the class's own skeleton the way TF2
// bonemerges items, so they follow the pose and the breathing.

import type * as Three from "three";

import { itemModelUrl } from "./assets";
import { showWornBodygroups, wearBodygroups } from "./bodygroups";
import { paintItem } from "./materials";
import type { TeamSkin } from "./team-skins";
import { disposeTree, eachBone, findUp, skinnedMeshes } from "./tree";

/** One item to put on, by its TF2 model path. */
export interface StageItem {
	/** Body groups of the class model this item sets, by name, to the choice
	 * TF2 shows, such as { hat: 1 } (a choice the model has no mesh for is
	 * blank, so the group is hidden). */
	bodygroups?: Readonly<Record<string, number>>;
	/** The weapon in the merc's hands, which a taunt can put away. */
	held?: boolean;
	/** TF2 model path under models/ without .mdl, such as
	 * "player/items/soldier/soldier_hat". */
	model: string;
	/** The second model (extra_wearable) of a weapon left in the pack: worn
	 * only when it rides the body (a banner's backpack); one that rides the
	 * gun's bones (GUN_BONE) is put away with the gun, as a Botkiller's head
	 * is. */
	packed?: boolean;
	/** Paint colour as 0xRRGGBB, for paintable items. */
	paint?: number;
}

/** Marks a mesh as an item, not part of the class's body. */
export const ITEM_MARK = "stageItem";

/** Marks a mesh of the weapon in the merc's hands, which a clip can hide. */
export const HELD_MARK = "stageHeld";

const REST_KEY = "stageRestPose";

/** The class's bones that carry the weapon in his hands (weapon_bone on the
 * right hand, weapon_bone_L on the left, and the parts under them, such as
 * weapon_bone_1), by name prefix as the class models name them. */
export const GUN_BONE = /^weapon_bone/i;

/** The bone an item's bone rides when neither it nor any bone above it is
 * one the class has: the model origin (the merc's feet, his facing). */
export const ORIGIN_BONE = "stage_origin";

/**
 * How the item models' own space turns into the class model's. TF2 draws an
 * item bone the class lacks, with no class bone above it, at the player's
 * origin by its own rest in the item model's space. The converted GLBs keep
 * Source's axes differently: a class model as (x, z, -y), as Blender's y-up
 * export writes it (tools/tf-assets source_space.py), and an item model as
 * (x, -y, -z), its root bones carrying the turn. So the item's space is the
 * class's turned a quarter about x. Measured on the served set: every item
 * whose root bone is a class bone resting in model space (the Wee Booties'
 * bip_pelvis and the rest) lands on the class bone by this turn alone.
 */
export const ITEM_SPACE_TURN = Math.PI / 2;

/** A bone name as TF2 looks it up: without regard to case
 * (Studio_BoneIndexByName compares with stricmp over the model's bone table,
 * which studiomdl sorts that way), so an item's "bip_foot_r" takes the
 * class's bip_foot_R. */
export function boneKey(name: string): string {
	return name.toLowerCase();
}

/** The class model's own bones by name (boneKey), noted before any item is
 * put on, so an item's bones of the same names never stand in for them. */
interface RestPose {
	bones: Map<string, Three.Bone>;
}

/**
 * Notes the class model's own skeleton: each bone by name, the first of a
 * name winning. Call it right after the model loads, before putOn adds
 * item bones of the same names.
 */
export function noteRestPose(merc: Three.Object3D) {
	const bones = new Map<string, Three.Bone>();
	eachBone(merc, (bone) => {
		const key = boneKey(bone.name);
		if (!bones.has(key)) {
			bones.set(key, bone);
		}
	});
	merc.userData[REST_KEY] = { bones } satisfies RestPose;
}

function restPose(merc: Three.Object3D): RestPose {
	if (!merc.userData[REST_KEY]) {
		noteRestPose(merc);
	}
	return merc.userData[REST_KEY] as RestPose;
}

/** The merc's model origin as a bone, in the item models' space (made once
 * per merc, on his root). */
function originBone(THREE: typeof Three, merc: Three.Object3D): Three.Bone {
	const found = merc.children.find((child) => child.name === ORIGIN_BONE);
	if (found) {
		return found as Three.Bone;
	}
	const origin = new THREE.Bone();
	origin.name = ORIGIN_BONE;
	origin.rotation.x = ITEM_SPACE_TURN;
	merc.add(origin);
	origin.updateMatrixWorld(true);
	return origin;
}

/**
 * The item bone that decides where one of an item's bones goes: the bone
 * itself or the nearest one above it whose name the class has, as TF2's
 * bonemerge matches every bone the class model has (the body, weapon_bone
 * and the weapon parts the class animates, weapon_targe for a shield,
 * medal_bone, the prp_ and hlp_ bones of coats and packs). Null when none
 * has: the bone rides the model origin.
 */
function mergedFrom(
	pose: RestPose,
	item: Three.Object3D,
	bone: Three.Bone
): Three.Object3D | null {
	return (
		findUp(bone, (at) => at !== item && pose.bones.has(boneKey(at.name))) ??
		null
	);
}

/**
 * The bind inverse for one of an item's bones once its carrier holds it.
 * Every bone uses its own matrix: some items' bones rest away from their
 * bind pose, so no one bone can stand for all. A bone below its merged
 * bone keeps its rest offset from it; a bone with none keeps its rest in
 * the item model's space, from the origin.
 */
function carriedInverse(
	item: Three.Object3D,
	bone: Three.Bone,
	own: Three.Matrix4,
	from: Three.Object3D | null
): Three.Matrix4 {
	if (from === bone) {
		return own.clone();
	}
	const space = from ?? item;
	return space.matrixWorld
		.clone()
		.invert()
		.multiply(bone.matrixWorld)
		.multiply(own);
}

/** Whether any skinned bone of an item merges onto the gun's bones. */
function ridesGun(pose: RestPose, item: Three.Object3D): boolean {
	return skinnedMeshes(item).some((mesh) =>
		mesh.skeleton.bones.some((bone) => {
			const from = mergedFrom(pose, item, bone);
			return from !== null && GUN_BONE.test(from.name);
		})
	);
}

/**
 * Binds every skinned mesh of an item to the class's bones of the same name,
 * the way TF2 bonemerges. Each vertex sits on the item's own bone by the
 * item's rest pose, and the class's bone of that name carries it. A bone the
 * class lacks (a jiggle bone, a gun's moving part) rides along with the
 * nearest bone above it that the class has, and one with none above it
 * rides the model origin.
 */
function bonemerge(
	THREE: typeof Three,
	merc: Three.Object3D,
	pose: RestPose,
	item: Three.Object3D,
	{ held = false, packed = false }: Pick<StageItem, "held" | "packed">
): Three.SkinnedMesh[] {
	item.updateMatrixWorld(true);
	if (packed && ridesGun(pose, item)) {
		return [];
	}
	const placed: Three.SkinnedMesh[] = [];
	for (const mesh of skinnedMeshes(item)) {
		const { boneInverses, bones } = mesh.skeleton;
		if (bones.length === 0) {
			continue;
		}
		const merged = bones.map((bone) => mergedFrom(pose, item, bone));
		const carried = merged.map((from) =>
			from
				? (pose.bones.get(boneKey(from.name)) as Three.Bone)
				: originBone(THREE, merc)
		);
		const inverses = bones.map((bone, index) =>
			carriedInverse(
				item,
				bone,
				boneInverses[index] as Three.Matrix4,
				merged[index] ?? null
			)
		);
		mesh.bind(new THREE.Skeleton(carried, inverses), new THREE.Matrix4());
		mesh.frustumCulled = false;
		mesh.userData[ITEM_MARK] = true;
		mesh.userData[HELD_MARK] = held;
		placed.push(mesh);
	}
	for (const mesh of placed) {
		merc.add(mesh);
	}
	return placed;
}

export interface Dressed {
	/** Takes everything put on back off, and frees it. */
	undress: () => void;
}

/**
 * Loads the items' models and puts them on the class model, in the team's
 * skin when `skin` is given (BLU; RED is the models' own). Each item's body
 * group choices are set as its model goes on, never for a model that fails
 * to load (it is left off, and the hair or head it would have hidden
 * stays); an item with no model of its own sets them at once. Answers once
 * every load has settled; undress takes off the models and their choices,
 * and each group then shows what is still worn.
 */
export async function putOn(
	THREE: typeof Three,
	load: (url: string) => Promise<{ scene: Three.Object3D }>,
	base: string,
	merc: Three.Object3D,
	items: readonly StageItem[],
	skin: TeamSkin | null = null
): Promise<Dressed> {
	// Choice 0 of every group, bar what is already worn.
	showWornBodygroups(merc);
	const takeOff: (() => void)[] = [];
	const added: Three.Object3D[] = [];
	const pose = restPose(merc);
	await Promise.all(
		items.map(async (item) => {
			if (!item.model) {
				takeOff.push(wearBodygroups(merc, item.bodygroups));
				return;
			}
			try {
				const gltf = await load(itemModelUrl(base, item.model));
				await skin?.wearItem(gltf.scene);
				paintItem(THREE, gltf.scene, item.paint);
				const placed = bonemerge(THREE, merc, pose, gltf.scene, item);
				added.push(...placed);
				if (placed.length > 0) {
					takeOff.push(wearBodygroups(merc, item.bodygroups));
				}
			} catch {
				// Left off: the merc still stands.
			}
		})
	);
	return {
		undress() {
			for (const off of takeOff.splice(0)) {
				off();
			}
			for (const mesh of added.splice(0)) {
				mesh.removeFromParent();
				disposeTree(THREE, mesh);
			}
		},
	};
}
