// The faults a worn item can have on a merc the stage built, and their
// limits, measured against TF2's own rules (worn-fit.ts). worn-matrix.ts
// runs it over every worn item of every class; each repo's tests feed it
// their own catalogs and models.
//
// Limits, in cm (the models are in metres):
// - MISS 0.1: every vertex within 0.1 cm of where TF2's bonemerge puts it.
//   The stage and TF2's rule agree to 0.000 cm on every served pair, while a
//   bone the class has but the item does not follow puts it 0.99 cm (the Wee
//   Booties' left foot) to 114 cm (the Crone's Dome on the pelvis) off.
// - REACH_SLACK 3: how much farther from the class bones it rides the drawn
//   item's nearest point may be than its own file puts it from its bones of
//   those names. A vertex on one bone keeps its distance to that bone
//   exactly (bonemerge moves the bone, never the vertex against it); the
//   distance to the next bone changes only as the stand pose moves that bone
//   against the one the item rides. Over the full served set (76,184 pairs,
//   8 Dec 2026) the largest gain is 2.48 cm: the Botkiller Stickybomb heads,
//   which ride weapon_bone while the Demoman's pose moves weapon_bone_1. An
//   item off its bones (the Crone's Dome on the pelvis) is 30 cm or more.
// - SHIELD_REACH 11: TF2 puts the nearest point of a shield 6.9 (Chargin'
//   Targe) to 10.0 cm (Tide Turner) from the forearm bone above the class's
//   weapon_targe, and one that misses weapon_targe 23 cm or more.
// - MIN_SIZE 0.5: the smallest served item (a badge) spans more than 1 cm;
//   a zero scale draws it as a point.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { type Dressed, ITEM_MARK, putOn, type StageItem } from "./dress";
import type { StageKit } from "./kit";
import type { BuiltMerc } from "./merc-build";
import { isSkinnedMesh } from "./tree";
import {
	carrierNames,
	classBones,
	drawnSize,
	engineMiss,
	foreignBones,
	gapToBone,
	isDrawn,
	reachToCarriers,
	restReach,
	shownParts,
} from "./worn-fit";

export const MISS = 0.1;
export const REACH_SLACK = 3;
export const SHIELD_REACH = 11;
export const MIN_SIZE = 0.5;

/** The class bone a shield is made to ride (TF2's demo.mdl has it on the
 * left forearm; no other class has one). */
export const SHIELD_BONE = "weapon_targe";

export const FAULT_KINDS = [
	"not-served",
	"engine-miss",
	"foreign-bone",
	"not-drawn",
	"away",
	"body-hidden",
	"body-left-hidden",
	"shield-reach",
] as const;

/**
 * not-served: a model of it is not in the served set.
 * engine-miss: a vertex is more than MISS from where TF2 draws it.
 * foreign-bone: it rides its own copy of a bone the class has.
 * not-drawn: no mesh, every mesh hidden or see-through, or smaller than
 *   MIN_SIZE.
 * away: its nearest point to the class bones it rides is more than
 *   REACH_SLACK farther than its own file puts it.
 * body-hidden: a body part is hidden that its data does not hide.
 * body-left-hidden: a body part stays hidden after it comes off.
 * shield-reach: a shield more than SHIELD_REACH from its forearm.
 */
export type WornFaultKind = (typeof FAULT_KINDS)[number];

export interface WornFault {
	detail: string;
	kind: WornFaultKind;
}

/** One class's merc, built once and dressed in one worn item after
 * another. */
export interface WornBench {
	/** Body parts shown with only the stock outfit on. */
	bare: string[];
	/** The class's bone names, lower case (TF2 looks them up so). */
	classNames: ReadonlySet<string>;
	cls: string;
	/** The bone above the class's shield bone, if it has one. */
	forearm: string | null;
	kit: StageKit;
	merc: BuiltMerc;
}

export function benchOf(
	kit: StageKit,
	cls: string,
	merc: BuiltMerc
): WornBench {
	const bones = classBones(merc.root);
	return {
		bare: shownParts(merc.root),
		classNames: new Set(bones.keys()),
		cls,
		forearm: bones.get(SHIELD_BONE)?.parent?.name ?? null,
		kit,
		merc,
	};
}

/** One item model on the merc: what it is, its file as loaded, and its
 * meshes as the stage placed them. */
export interface WornModel {
	meshes: Three.SkinnedMesh[];
	model: string;
	reference: GLTF;
}

export interface WornMeasure {
	/** The class bones its meshes ride, by name. */
	carriers: string[];
	faults: WornFault[];
	/** The largest distance its drawn nearest point is past its file's, cm
	 * (null when it rides no class bone). */
	reachGain: number | null;
	/** Bones of it that reach no class bone and ride the model origin. */
	rootless: string[];
}

const cm = (value: number) =>
	Number.isFinite(value) ? `${value.toFixed(2)} cm` : "none";

/** The faults of one item model as drawn on the merc now. */
export function modelFaults(bench: WornBench, worn: WornModel): WornMeasure {
	const { THREE } = bench.kit;
	const { root } = bench.merc;
	const faults: WornFault[] = [];
	const add = (kind: WornFaultKind, detail: string) =>
		faults.push({ detail: `${worn.model}: ${detail}`, kind });
	if (worn.meshes.length === 0) {
		add("not-drawn", "no mesh on the merc");
		return { carriers: [], faults, reachGain: null, rootless: [] };
	}
	const foreign = foreignBones(root, worn.meshes);
	if (foreign.length > 0) {
		add("foreign-bone", `rides its own ${foreign.join(", ")}`);
	}
	const miss = engineMiss(THREE, root, worn.meshes, worn.reference);
	if (miss.checked === 0 || miss.miss > MISS) {
		add("engine-miss", `${cm(miss.miss)} from TF2's bonemerge`);
	}
	const shown = worn.meshes.filter(isDrawn);
	const size = drawnSize(THREE, shown);
	if (shown.length === 0) {
		add("not-drawn", "every mesh hidden");
	} else if (size < MIN_SIZE) {
		add("not-drawn", `${cm(size)} across`);
	}
	const reach = reachToCarriers(root, shown);
	const rest = restReach(THREE, worn.reference, bench.classNames);
	const reachGain = reach === null || rest === null ? null : reach - rest;
	if (reachGain !== null && reachGain > REACH_SLACK) {
		add(
			"away",
			`${cm(reach as number)} from its bones, its file ${cm(rest as number)}`
		);
	}
	const carriers = carrierNames(worn.meshes).filter((name) =>
		bench.classNames.has(name.toLowerCase())
	);
	if (bench.forearm && isShield(worn.reference)) {
		const gap = gapToBone(root, shown, bench.forearm);
		if (gap > SHIELD_REACH) {
			add("shield-reach", `${cm(gap)} from ${bench.forearm}`);
		}
	}
	return { carriers, faults, reachGain, rootless: miss.rootless };
}

/** Whether an item's own file names the shield bone: it is made to ride
 * the forearm, however the stage placed it. */
function isShield(reference: GLTF): boolean {
	let found = false;
	reference.scene.traverse((node) => {
		found ||= node.name.toLowerCase() === SHIELD_BONE;
	});
	return found;
}

/** The groups a set of items sets (choice above 0). */
function namedGroups(items: readonly StageItem[]): Set<string> {
	return new Set(
		items.flatMap((item) =>
			Object.entries(item.bodygroups ?? {})
				.filter(([, choice]) => choice > 0)
				.map(([group]) => group)
		)
	);
}

/** Body parts shown now that differ from the bare merc's in a group the
 * items do not name. */
export function bodyFaults(
	bench: WornBench,
	items: readonly StageItem[]
): WornFault[] {
	const named = namedGroups(items);
	const free = (part: string) => !named.has(part.split("/")[0] as string);
	const shown = shownParts(bench.merc.root).filter(free);
	const bare = bench.bare.filter(free);
	const hidden = bare.filter((part) => !shown.includes(part));
	const extra = shown.filter((part) => !bare.includes(part));
	if (hidden.length === 0 && extra.length === 0) {
		return [];
	}
	return [
		{
			detail: `hides ${hidden.join(", ") || "nothing"}, shows ${extra.join(", ") || "nothing"} it does not name`,
			kind: "body-hidden",
		},
	];
}

/** The stage's item meshes on the merc, shown or not. */
export function itemMeshes(root: Three.Object3D): Three.SkinnedMesh[] {
	const out: Three.SkinnedMesh[] = [];
	root.traverse((node) => {
		if (isSkinnedMesh(node) && node.userData[ITEM_MARK]) {
			out.push(node);
		}
	});
	return out;
}

/** Changes to a model on its way on, which is how a check shows that it
 * catches a fault. */
export interface EditWorn {
	/** Also change the file the check measures against: the item's own
	 * data is so (an item whose bones reach no class bone). */
	asFile?: boolean;
	/** After the stage put it on: its meshes on the merc. */
	placed?: (
		model: string,
		meshes: Three.SkinnedMesh[],
		root: Three.Object3D
	) => void;
	/** The fresh copy, before the stage puts it on. */
	scene?: (model: string, scene: Three.Object3D) => void;
}

export interface WornCheck extends WornMeasure {
	/** Item meshes the stage put on the merc. */
	meshes: number;
	/** Its models none of whose bones reaches a class bone: TF2 draws them
	 * at the model origin by their own rest (the Spy's TF2Connexion medal,
	 * whose one bone is participant_lod1). */
	unmerged: string[];
}

/** The file an item is measured against: as loaded, or changed by an
 * edit that stands for the item's own data. */
function fileOf(
	bench: WornBench,
	file: GLTF,
	item: StageItem,
	edit?: EditWorn
): GLTF {
	if (!(edit?.asFile && edit.scene)) {
		return file;
	}
	const scene = bench.kit.cloneSkinned(file.scene);
	edit.scene(item.model, scene);
	return { ...file, scene: scene as Three.Group };
}

/**
 * Puts the items on the bench merc with the stage's own putOn, one model at
 * a time so each model's meshes are known, measures every fault, then takes
 * them off and checks the body is back as it was. `reference` answers each
 * model's file as loaded (a fresh copy goes on).
 */
export async function checkWorn(
	bench: WornBench,
	items: readonly StageItem[],
	reference: (model: string) => GLTF,
	edit?: EditWorn
): Promise<WornCheck> {
	const { THREE, cloneSkinned } = bench.kit;
	const { root } = bench.merc;
	const worn: WornModel[] = [];
	const dressed: Dressed[] = [];
	for (const item of items) {
		const before = new Set(itemMeshes(root));
		const file = item.model
			? fileOf(bench, reference(item.model), item, edit)
			: null;
		const load = () => {
			const scene = cloneSkinned((file as GLTF).scene);
			edit?.scene?.(item.model, scene);
			return Promise.resolve({ scene });
		};
		// biome-ignore lint/performance/noAwaitInLoops: one model at a time, so each model's meshes are known
		dressed.push(await putOn(THREE, load, "", root, [item]));
		if (file) {
			const meshes = itemMeshes(root).filter((mesh) => !before.has(mesh));
			edit?.placed?.(item.model, meshes, root);
			worn.push({ meshes, model: item.model, reference: file });
		}
	}
	const faults: WornFault[] = [];
	const rootless = new Set<string>();
	const carriers = new Set<string>();
	const unmerged: string[] = [];
	let reachGain: number | null = null;
	for (const one of worn) {
		const measure = modelFaults(bench, one);
		faults.push(...measure.faults);
		if (one.meshes.length > 0 && measure.carriers.length === 0) {
			unmerged.push(one.model);
		}
		for (const name of measure.carriers) {
			carriers.add(name);
		}
		for (const bone of measure.rootless) {
			rootless.add(`${one.model} ${bone}`);
		}
		if (measure.reachGain !== null) {
			reachGain = Math.max(reachGain ?? measure.reachGain, measure.reachGain);
		}
	}
	faults.push(...bodyFaults(bench, items));
	for (const one of dressed) {
		one.undress();
	}
	const after = shownParts(root);
	if (after.join() !== bench.bare.join()) {
		faults.push({
			detail: `after it comes off shows ${after.join(", ")}, bare ${bench.bare.join(", ")}`,
			kind: "body-left-hidden",
		});
	}
	return {
		carriers: [...carriers].sort(),
		faults,
		meshes: worn.reduce((sum, one) => sum + one.meshes.length, 0),
		reachGain,
		rootless: [...rootless],
		unmerged,
	};
}
