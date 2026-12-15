// Cases built to have each fault the worn check looks for, on real models:
// a repo's test runs them and expects each to be caught. A hat that rides
// bip_head and a shield that rides weapon_targe are enough; the repo picks
// ones whose files it has.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { wearBodygroups } from "./bodygroups";
import { catalogItem } from "./catalog";
import { ORIGIN_BONE } from "./dress";
import type { StageKit } from "./kit";
import {
	checkWorn,
	type EditWorn,
	type WornFault,
	type WornFaultKind,
} from "./worn-check";
import { benchFor, runWornMatrix, type WornSet } from "./worn-matrix";
import { wornPairs } from "./worn-pairs";

/** A worn item by class and definition index. */
export interface WornPick {
	cls: string;
	defindex: string;
}

/** Each case's name: a fault kind, or the item whose bones reach no class
 * bone put somewhere other than the model origin. */
export type CaseName = WornFaultKind | "rootless-moved";

export interface CaseResult {
	faults: WornFault[];
	/** Bones riding the model origin. */
	rootless: string[];
}

/** How far the away case draws an item off its bones: metres, in world
 * space (a shift in a bone's own space would be scaled by the bone). */
const AWAY = 0.5;

/** Renames the item's bones the class has, so it follows none of them. */
function unfollow(names: (name: string) => boolean): EditWorn["scene"] {
	return (_model, scene) => {
		scene.traverse((node) => {
			if (names(node.name)) {
				node.name = `${node.name}_unfollowed`;
			}
		});
	};
}

/** The first body part the merc shows with a choice above 0 to switch to,
 * as group name. */
function switchableGroup(root: Three.Object3D): string | null {
	let group: string | null = null;
	root.traverse((node) => {
		if (!group && Number(node.userData.choice) > 0) {
			group = String(node.userData.bodygroup);
		}
	});
	return group;
}

/** The edit that builds each case on the pick it uses. */
function caseEdits(
	THREE: typeof Three
): Record<
	Exclude<CaseName, "not-served">,
	{ edit: EditWorn; on: "hat" | "shield" }
> {
	return {
		away: {
			edit: {
				// Bound half a metre off its bones: the class bones still
				// carry it, but it is drawn away from them.
				placed: (_model, meshes, root) => {
					root.updateMatrixWorld(true);
					const off = new THREE.Matrix4().makeTranslation(0, AWAY, 0);
					for (const mesh of meshes) {
						const { boneInverses, bones } = mesh.skeleton;
						mesh.skeleton.boneInverses = boneInverses.map((inverse, index) => {
							const world = (bones[index] as Three.Bone).matrixWorld;
							return world
								.clone()
								.invert()
								.multiply(off)
								.multiply(world)
								.multiply(inverse);
						});
					}
				},
			},
			on: "hat",
		},
		"body-hidden": {
			edit: {
				placed: (_model, _meshes, root) => {
					let part: Three.Object3D | undefined;
					root.traverse((node) => {
						if (
							!part &&
							node.userData.bodygroup !== undefined &&
							node.visible
						) {
							part = node;
						}
					});
					if (part) {
						part.visible = false;
					}
				},
			},
			on: "hat",
		},
		"body-left-hidden": {
			edit: {
				placed: (_model, _meshes, root) => {
					const group = switchableGroup(root);
					if (group) {
						// Put on and never taken off.
						wearBodygroups(root, { [group]: 1 });
					}
				},
			},
			on: "hat",
		},
		"engine-miss": {
			edit: { scene: unfollow((name) => name.startsWith("bip_")) },
			on: "hat",
		},
		"foreign-bone": {
			edit: {
				placed: (_model, meshes) => {
					for (const mesh of meshes) {
						const own = new THREE.Bone();
						own.name = mesh.skeleton.bones[0]?.name ?? "bone";
						mesh.skeleton.bones[0] = own;
					}
				},
			},
			on: "hat",
		},
		"not-drawn": {
			edit: {
				placed: (_model, meshes) => {
					for (const mesh of meshes) {
						const material = (mesh.material as Three.Material).clone();
						material.transparent = true;
						material.opacity = 0;
						mesh.material = material;
					}
				},
			},
			on: "hat",
		},
		"rootless-moved": {
			edit: {
				asFile: true,
				placed: (_model, _meshes, root) => {
					const origin = root.getObjectByName(ORIGIN_BONE);
					origin?.rotation.set(0, 0, 0);
					origin?.updateMatrixWorld(true);
				},
				scene: unfollow(() => true),
			},
			on: "hat",
		},
		"shield-reach": {
			edit: { scene: unfollow((name) => name === "weapon_targe") },
			on: "shield",
		},
	};
}

/** The pick's own items in its plain style. */
function pairFor(set: WornSet, pick: WornPick) {
	const pair = wornPairs(set.catalog(pick.cls)).find(
		(one) => one.defindex === pick.defindex && one.style === undefined
	);
	if (!pair) {
		throw new Error(`${pick.cls} ${pick.defindex} is not a worn item`);
	}
	return pair;
}

/** Checks one pick on a fresh merc, with an edit. */
async function checkPick(
	kit: StageKit,
	set: WornSet,
	pick: WornPick,
	edit?: EditWorn
): Promise<CaseResult> {
	const pair = pairFor(set, pick);
	const loaded = await Promise.all(
		pair.models.map((model) => set.model(model))
	);
	const files = new Map(
		pair.models.map((model, index) => [model, loaded[index] as GLTF])
	);
	const bench = await benchFor(kit, set, pick.cls);
	const result = await checkWorn(
		bench,
		pair.own,
		(model) => files.get(model) as GLTF,
		edit
	);
	bench.merc.release();
	return { faults: result.faults, rootless: result.rootless };
}

/** The item whose bones reach no class bone, put where TF2 puts it (the
 * model origin): no fault, every bone listed as riding the origin. */
export function rootlessCase(
	kit: StageKit,
	set: WornSet,
	hat: WornPick
): Promise<CaseResult> {
	return checkPick(kit, set, hat, {
		asFile: true,
		scene: unfollow(() => true),
	});
}

/** Every case, by name. */
export async function faultCases(
	kit: StageKit,
	set: WornSet,
	picks: { hat: WornPick; shield: WornPick }
): Promise<Record<CaseName, CaseResult>> {
	const hatModel = catalogItem(
		set.catalog(picks.hat.cls),
		Number(picks.hat.defindex)
	)?.m;
	const unserved = await runWornMatrix(
		kit,
		{ ...set, has: (model) => model !== hatModel && set.has(model) },
		{
			full: true,
			only: (pair) =>
				pair.cls === picks.hat.cls &&
				pair.defindex === picks.hat.defindex &&
				pair.style === undefined,
		}
	);
	const out: Partial<Record<CaseName, CaseResult>> = {
		"not-served": { faults: unserved.faults, rootless: [] },
	};
	for (const [name, { edit, on }] of Object.entries(caseEdits(kit.THREE))) {
		// biome-ignore lint/performance/noAwaitInLoops: one merc at a time
		out[name as CaseName] = await checkPick(kit, set, picks[on], edit);
	}
	return out as Record<CaseName, CaseResult>;
}
