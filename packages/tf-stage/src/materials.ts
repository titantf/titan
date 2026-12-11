// How TF2's surfaces look on the stage: item paint by the texture's alpha,
// alpha test and blend as the converter marked them, and no real metal.

import type * as Three from "three";

import { eachMesh, materialsOf } from "./tree";

/** What the converter (tools/tf-assets) writes on each material's extras. */
interface TfMaterialExtras {
	/** "test" for cut-out alpha, "blend" for see-through. */
	rn_alpha?: string;
	/** Set where the texture's alpha is a paint mask. */
	rn_mask?: unknown;
	/** The material's own tint, "#rrggbb". */
	rn_tint?: unknown;
}

const WHITE = 0xff_ff_ff;

/** The fragment shader step that multiplies the map by the paint where the
 * map's alpha is high. */
const PAINT_FRAGMENT = `#ifdef USE_MAP
	vec4 paintTexel = texture2D( map, vMapUv );
	diffuseColor.rgb *= mix( paintTexel.rgb, paintTexel.rgb * paintTint, paintTexel.a );
#endif`;

function ownTint(extras: TfMaterialExtras): string | undefined {
	return typeof extras.rn_tint === "string" ? extras.rn_tint : undefined;
}

/** Where paintItem notes a material's paint, for a look that redraws it. */
const PAINT_KEY = "stagePaintTint";

/** The paint a paint-masked material wears, or undefined. */
export function paintOf(material: Three.Material): Three.Color | undefined {
	return material.userData[PAINT_KEY] as Three.Color | undefined;
}

/** Puts TF2's paint step into a shader whose material has a map. */
export function paintShader(
	shader: Three.WebGLProgramParametersWithUniforms,
	tint: Three.Color
): void {
	shader.uniforms.paintTint = { value: tint };
	shader.fragmentShader = `uniform vec3 paintTint;\n${shader.fragmentShader.replace(
		"#include <map_fragment>",
		PAINT_FRAGMENT
	)}`;
}

/** A paint-masked material: opaque, its map tinted by `tint` through the
 * map's alpha. */
function applyPaintMask(
	material: Three.MeshStandardMaterial,
	tint: Three.Color
) {
	material.transparent = false;
	material.alphaTest = 0;
	material.depthWrite = true;
	material.userData[PAINT_KEY] = tint;
	material.onBeforeCompile = (shader) => paintShader(shader, tint);
	material.customProgramCacheKey = () => `paint-${tint.getHexString()}`;
	material.needsUpdate = true;
}

/** An unmasked material: alpha test or blend as marked, its own tint laid
 * over its colour. */
function applyOwnLook(
	THREE: typeof Three,
	material: Three.MeshStandardMaterial,
	extras: TfMaterialExtras
) {
	if (extras.rn_alpha === "test") {
		material.transparent = false;
		material.alphaTest = 0.5;
		material.needsUpdate = true;
	} else if (extras.rn_alpha !== "blend") {
		material.transparent = false;
	}
	const tint = ownTint(extras);
	if (tint !== undefined) {
		material.color.multiply(new THREE.Color(tint));
	}
}

/**
 * TF2 paints an item by its texture's alpha: where alpha is high the colour
 * is multiplied by the paint, elsewhere it is left alone. Unpainted, the
 * material's own tint is used.
 */
export function paintItem(
	THREE: typeof Three,
	root: Three.Object3D,
	paint?: number
): void {
	eachMesh(root, (mesh) => {
		mesh.frustumCulled = false;
		for (const material of materialsOf(mesh)) {
			const standard = material as Three.MeshStandardMaterial;
			const extras = standard.userData as TfMaterialExtras;
			if (extras.rn_mask) {
				const own = ownTint(extras);
				const tint =
					paint ??
					(own === undefined ? WHITE : Number.parseInt(own.slice(1), 16));
				applyPaintMask(standard, new THREE.Color(tint));
			} else {
				applyOwnLook(THREE, standard, extras);
			}
		}
	});
}

/**
 * TF2 shades cloth, skin and guns alike, with no real metal: a converted
 * item marked fully metallic would only mirror the room and read black.
 * Safe to repeat on shared materials.
 */
export function tameMetal(root: Three.Object3D): void {
	eachMesh(root, (mesh) => {
		mesh.frustumCulled = false;
		for (const material of materialsOf(mesh)) {
			const standard = material as Three.MeshStandardMaterial;
			if (standard.isMeshStandardMaterial) {
				standard.metalness = Math.min(standard.metalness, 0.15);
				standard.roughness = Math.max(standard.roughness, 0.55);
			}
		}
	});
}
