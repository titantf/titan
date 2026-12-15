// One named item checked the way a page draws it: the class's merc built by
// the stage's buildMerc from outfitFor (the item picked, stock in the other
// slots, the weapon in his hands in its pose), then the item's own models
// found on him and measured (worn-check.ts). A held weapon's second model
// (a banner's backpack) is checked while another weapon is in his hands, as
// /loadout shows it by default.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { catalogItem, outfitFor } from "./catalog";
import { HELD_MARK } from "./dress";
import type { StageKit } from "./kit";
import { buildMerc } from "./merc-build";
import {
	bodyFaults,
	type EditWorn,
	itemMeshes,
	modelFaults,
	type WornFault,
} from "./worn-check";
import { carrierNames } from "./worn-fit";
import { benchFor, modelOfUrl, type WornSet } from "./worn-matrix";

const MODEL_KEY = "wornModel";

export interface NamedCheck {
	/** The class bones its meshes ride, by name. */
	carriers: string[];
	/** Its meshes drawn on the merc. */
	drawn: number;
	faults: WornFault[];
	/** Its models the set lacks (none on the full set). */
	missing: string[];
	/** Its models it puts on. */
	models: string[];
}

/** The models a picked item puts on the merc, the weapon in his hands left
 * out. */
function wornModels(outfit: ReturnType<typeof outfitFor>, own: Set<string>) {
	return [
		...new Set(
			outfit.items
				.filter((item) => !item.held && own.has(item.model))
				.map((item) => item.model)
		),
	];
}

export async function checkNamed(
	kit: StageKit,
	set: WornSet,
	cls: string,
	defindex: number,
	edit?: EditWorn
): Promise<NamedCheck> {
	const catalog = set.catalog(cls);
	const entry = catalogItem(catalog, defindex);
	const own = new Set(
		[entry?.m, entry?.x].filter((model): model is string => Boolean(model))
	);
	const outfit = outfitFor(catalog, [{ defindex }]);
	const models = wornModels(outfit, own);
	const missing = models.filter((model) => !set.has(model));
	const files = new Map<string, GLTF>();
	const merc = await buildMerc({
		base: "",
		gltf: await set.classModel(cls),
		items: outfit.items.filter((item) => !missing.includes(item.model)),
		kit,
		load: async (url) => {
			const model = modelOfUrl(url);
			const gltf = await set.model(model);
			if (own.has(model)) {
				files.set(model, await set.model(model));
				edit?.scene?.(model, gltf.scene);
			}
			gltf.scene.traverse((node: Three.Object3D) => {
				node.userData[MODEL_KEY] = model;
			});
			return gltf;
		},
		pose: outfit.pose ?? "idle",
		reducedMotion: true,
		skin: null,
		stances: set.stances(cls),
	});
	const bare = await benchFor(kit, set, cls);
	const bench = { ...bare, merc };
	const faults: WornFault[] = [];
	let drawn = 0;
	const carriers = new Set<string>();
	const mine = itemMeshes(merc.root).filter(
		(mesh) => !mesh.userData[HELD_MARK]
	);
	for (const model of models.filter((one) => !missing.includes(one))) {
		const meshes = mine.filter((mesh) => mesh.userData[MODEL_KEY] === model);
		const measure = modelFaults(bench, {
			meshes,
			model,
			reference: files.get(model) as GLTF,
		});
		faults.push(...measure.faults);
		drawn += meshes.filter((mesh) => mesh.visible).length;
		for (const name of carrierNames(meshes)) {
			carriers.add(name);
		}
	}
	faults.push(
		...bodyFaults(
			bench,
			outfit.items.filter((item) => own.has(item.model) || !item.model)
		)
	);
	merc.release();
	bare.merc.release();
	return {
		carriers: [...carriers].sort(),
		drawn,
		faults,
		missing,
		models,
	};
}
