// Dresses a class model in TF2 items: hats, miscs and weapons, each loaded
// from its own small GLB and bound to the class's own skeleton the way TF2
// bonemerges items, so they follow the pose and the breathing.

import type * as Three from "three";

import { itemModelUrl } from "./assets";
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
	/** Paint colour as 0xRRGGBB, for paintable items. */
	paint?: number;
}

/** Marks a mesh as an item, not part of the class's body. */
export const ITEM_MARK = "stageItem";

/** Marks a mesh of the weapon in the merc's hands, which a clip can hide. */
export const HELD_MARK = "stageHeld";

const REST_KEY = "stageRestPose";

/** The class model's own bones by name, noted before any item is put on,
 * so an item's bones of the same name never stand in for them. */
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
		if (!bones.has(bone.name)) {
			bones.set(bone.name, bone);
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

/** The class's bones an item follows: the body, and the held weapon's root.
 * Other bones of the same name (the stock weapon's own parts, such as
 * weapon_bone_1) belong to another model. */
function followsMerc(name: string): boolean {
	return (
		name.startsWith("bip_") ||
		name === "weapon_bone" ||
		name === "weapon_bone_L"
	);
}

function fallbackBone(
	pose: RestPose,
	item: Three.Object3D
): string | undefined {
	if (item.getObjectByName("weapon_bone") && pose.bones.has("weapon_bone")) {
		return "weapon_bone";
	}
	if (pose.bones.has("bip_pelvis")) {
		return "bip_pelvis";
	}
	return pose.bones.keys().next().value;
}

/**
 * The bind inverse for one of an item's bones once the class's bone `name`
 * carries it. Every bone uses its own matrix: some items' bones rest away
 * from their bind pose, so no one bone can stand for all.
 */
function carriedInverse(
	item: Three.Object3D,
	bone: Three.Bone,
	own: Three.Matrix4,
	name: string
): Three.Matrix4 {
	if (bone.name === name) {
		return own.clone();
	}
	// Not above it (a loose bone given to the gun or the pelvis): the item's
	// own bone of that name, if it has one, by the rest pose.
	const carrier =
		findUp(bone.parent, (at) => at.name === name) ?? item.getObjectByName(name);
	if (!carrier) {
		return own.clone();
	}
	return carrier.matrixWorld
		.clone()
		.invert()
		.multiply(bone.matrixWorld)
		.multiply(own);
}

/**
 * Binds every skinned mesh of an item to the class's bones of the same name,
 * the way TF2 bonemerges. Each vertex sits on the item's own bone by the
 * item's rest pose, and the class's bone of that name carries it. A bone the
 * class lacks (a jiggle bone, a gun's moving part) rides along with the
 * nearest bone above it that the class has.
 */
function bonemerge(
	THREE: typeof Three,
	merc: Three.Object3D,
	pose: RestPose,
	item: Three.Object3D
): Three.SkinnedMesh[] {
	item.updateMatrixWorld(true);
	// A loose bone (a weapon's stat clock) rides the gun if the item is one.
	const fallback = fallbackBone(pose, item);
	const carrierName = (bone: Three.Bone): string | undefined =>
		findUp(bone, (at) => followsMerc(at.name) && pose.bones.has(at.name))
			?.name ?? fallback;
	const placed: Three.SkinnedMesh[] = [];
	for (const mesh of skinnedMeshes(item)) {
		const { boneInverses, bones } = mesh.skeleton;
		const names = bones.map(carrierName);
		if (bones.length === 0 || names.some((name) => !name)) {
			continue;
		}
		const carried = names.map(
			(name) => pose.bones.get(name as string) as Three.Bone
		);
		const inverses = bones.map((bone, index) =>
			carriedInverse(
				item,
				bone,
				boneInverses[index] as Three.Matrix4,
				names[index] as string
			)
		);
		mesh.bind(new THREE.Skeleton(carried, inverses), new THREE.Matrix4());
		mesh.frustumCulled = false;
		mesh.userData[ITEM_MARK] = true;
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

/** The choice each body group shows for these items: what an item sets, the
 * highest if two set one group. Groups no item sets show choice 0. */
export function bodygroupChoices(
	items: readonly StageItem[]
): Map<string, number> {
	const chosen = new Map<string, number>();
	for (const item of items) {
		for (const [group, choice] of Object.entries(item.bodygroups ?? {})) {
			chosen.set(group, Math.max(chosen.get(group) ?? 0, choice));
		}
	}
	return chosen;
}

/**
 * Shows each body group's chosen mesh and hides its others, as TF2 does: a
 * class model holds every choice (Spy's disguise mask, Heavy's spare hands)
 * and shows choice 0 unless an item sets another. Answers how to undo it.
 */
function setBodygroups(
	merc: Three.Object3D,
	chosen: ReadonlyMap<string, number>
): () => void {
	const changed: [Three.Object3D, boolean][] = [];
	merc.traverse((child) => {
		const group = child.userData.bodygroup;
		if (typeof group !== "string") {
			return;
		}
		const choice = Number(child.userData.choice ?? 0);
		const show = choice === (chosen.get(group) ?? 0);
		if (child.visible !== show) {
			changed.push([child, child.visible]);
			child.visible = show;
		}
	});
	return () => {
		for (const [child, visible] of changed) {
			child.visible = visible;
		}
	};
}

/**
 * Loads the items' models and puts them on the class model, in the team's
 * skin when `skin` is given (BLU; RED is the models' own). Body groups show
 * the choice the items set. Answers once every model is on; a model that
 * fails to load is left off.
 */
export async function putOn(
	THREE: typeof Three,
	load: (url: string) => Promise<{ scene: Three.Object3D }>,
	base: string,
	merc: Three.Object3D,
	items: readonly StageItem[],
	skin: TeamSkin | null = null
): Promise<Dressed> {
	const unsetBodygroups = setBodygroups(merc, bodygroupChoices(items));
	const added: Three.Object3D[] = [];
	const pose = restPose(merc);
	await Promise.all(
		items.map(async (item) => {
			if (!item.model) {
				return;
			}
			try {
				const gltf = await load(itemModelUrl(base, item.model));
				await skin?.wearItem(gltf.scene);
				paintItem(THREE, gltf.scene, item.paint);
				const meshes = bonemerge(THREE, merc, pose, gltf.scene);
				for (const mesh of meshes) {
					mesh.userData[HELD_MARK] = item.held === true;
				}
				added.push(...meshes);
			} catch {
				// Left off: the merc still stands.
			}
		})
	);
	return {
		undress() {
			unsetBodygroups();
			for (const mesh of added) {
				mesh.removeFromParent();
				disposeTree(THREE, mesh);
			}
		},
	};
}
