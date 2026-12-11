// A merc's team skin. Class models and items are converted in their RED
// look; skins/blu.json (tools/tf-assets/skins.py) says, per RED material,
// what BLU changes: another texture, another tint. A BLU merc wears the
// same loaded model with those swapped in, so a model is loaded once
// whichever team wears it:
//
// - the class body's materials are shared by every clone of the model, so
//   a BLU body gets twins, made once per stage and shared by every BLU clone;
// - an item's materials are its own (one load per merc), so they change in
//   place, before the item is painted.

import type * as Three from "three";
import { z } from "zod";

import { fetchJsonOnce, skinIndexUrl, skinTextureUrl } from "./assets";
import { promiseCache } from "./cache";
import type { StageKit } from "./kit";
import { hexColorSchema } from "./scene-schema";
import type { TeamId } from "./team";
import { eachMesh, materialsOf } from "./tree";

export const SKIN_INDEX_VERSION = 1;

const skinLookSchema = z
	.object({
		/** The team's texture, by its path under TF2's materials/. */
		map: z.string().min(1).max(300).optional(),
		/** The team's unpainted tint, "#rrggbb". */
		tint: hexColorSchema.optional(),
	})
	.strict();

export type SkinLook = z.infer<typeof skinLookSchema>;

/** skins/<team>.json: what the team changes, by RED material path. */
export const skinIndexSchema = z.object({
	materials: z.record(z.string(), skinLookSchema),
	version: z.literal(SKIN_INDEX_VERSION),
});

const BACKSLASHES = /\\/gu;
const MATERIALS_PREFIX = /^\/?materials\//u;
const VMT_EXTENSION = /\.vmt$/u;

/** A material's path as the skin index keys it: the TF2 material path the
 * converter names it by, lower case, forward slashes, no materials/ or
 * .vmt. */
export function materialKey(name: string): string {
	return name
		.toLowerCase()
		.replace(BACKSLASHES, "/")
		.replace(MATERIALS_PREFIX, "")
		.replace(VMT_EXTENSION, "");
}

/** The tint key the converter writes on an item material (materials.ts
 * reads it when it paints the item). */
const TINT_EXTRA = "rn_tint";

export interface TeamSkin {
	/** A class model clone in the team's skin: its shared materials swapped
	 * for the team's twins. Call it before any item is put on. */
	wearBody: (root: Three.Object3D) => Promise<void>;
	/** An item in the team's skin, its own materials changed in place.
	 * Call it before the item is painted. */
	wearItem: (root: Three.Object3D) => Promise<void>;
}

export interface TeamSkins {
	/** Frees every texture and twin made. */
	dispose: () => void;
	/** True when the site has the team's skins (RED always: the models'
	 * own look). */
	has: (team: TeamId) => Promise<boolean>;
	/** The team's skin, or null for RED (the models' own look). */
	skin: (team: TeamId) => Promise<TeamSkin | null>;
}

type Looks = Readonly<Record<string, SkinLook>>;

export function createTeamSkins(kit: StageKit, base: string): TeamSkins {
	const { THREE } = kit;
	const loader = new THREE.TextureLoader();
	const textures = promiseCache(async (path): Promise<Three.Texture> => {
		const loaded = await loader.loadAsync(skinTextureUrl(base, path));
		// As glTF lays its textures: not flipped, sRGB, repeating.
		loaded.flipY = false;
		loaded.colorSpace = THREE.SRGBColorSpace;
		loaded.wrapS = THREE.RepeatWrapping;
		loaded.wrapT = THREE.RepeatWrapping;
		return loaded;
	});
	/** A team without an index (not converted yet) wears the RED look. */
	const indexes = promiseCache(async (team): Promise<Looks> => {
		try {
			const raw = await fetchJsonOnce<unknown>(skinIndexUrl(base, team));
			return skinIndexSchema.parse(raw).materials;
		} catch {
			return {};
		}
	});
	const twins = new Map<Three.Material, Promise<Three.Material>>();

	/** The team's texture, or null when it does not load (the RED one
	 * stays). */
	function texture(look: SkinLook): Promise<Three.Texture | null> {
		return look.map
			? textures.get(look.map).catch(() => null)
			: Promise.resolve(null);
	}

	function bodyTwin(material: Three.Material, look: SkinLook) {
		let twin = twins.get(material);
		if (!twin) {
			twin = texture(look).then((map) => {
				const made = material.clone() as Three.MeshStandardMaterial;
				made.name = material.name;
				if (map) {
					made.map = map;
				}
				if (look.tint) {
					made.color.multiply(new THREE.Color(look.tint));
				}
				return made;
			});
			twins.set(material, twin);
		}
		return twin;
	}

	async function wearItemMaterial(material: Three.Material, look: SkinLook) {
		const standard = material as Three.MeshStandardMaterial;
		const map = await texture(look);
		if (map) {
			standard.map?.dispose();
			// A copy on the same image: the item frees its own copy, the image
			// stays for every other merc wearing it.
			standard.map = map.clone();
		}
		if (look.tint) {
			standard.userData[TINT_EXTRA] = look.tint;
		}
		standard.needsUpdate = true;
	}

	function skinFor(looks: Looks): TeamSkin {
		const lookOf = (material: Three.Material) =>
			looks[materialKey(material.name)];
		return {
			async wearBody(root) {
				const swaps: Promise<void>[] = [];
				eachMesh(root, (mesh) => {
					const own = materialsOf(mesh);
					if (!own.some(lookOf)) {
						return;
					}
					const worn = own.map((material) => {
						const look = lookOf(material);
						return look ? bodyTwin(material, look) : material;
					});
					swaps.push(
						Promise.all(worn).then((materials) => {
							mesh.material = Array.isArray(mesh.material)
								? materials
								: (materials[0] as Three.Material);
						})
					);
				});
				await Promise.all(swaps);
			},
			async wearItem(root) {
				const changes: Promise<void>[] = [];
				eachMesh(root, (mesh) => {
					for (const material of materialsOf(mesh)) {
						const look = lookOf(material);
						if (look) {
							changes.push(wearItemMaterial(material, look));
						}
					}
				});
				await Promise.all(changes);
			},
		};
	}

	return {
		dispose() {
			for (const twin of twins.values()) {
				twin.then((made) => made.dispose()).catch(() => undefined);
			}
			twins.clear();
			for (const pending of textures.pending()) {
				pending.then((loaded) => loaded.dispose()).catch(() => undefined);
			}
		},
		async has(team) {
			if (team === "red") {
				return true;
			}
			return Object.keys(await indexes.get(team)).length > 0;
		},
		async skin(team) {
			if (team === "red") {
				return null;
			}
			return skinFor(await indexes.get(team));
		},
	};
}
