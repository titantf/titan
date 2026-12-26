// How TF2's surfaces look in every 3D scene of the site: item paint by the
// texture's alpha, alpha test and blend as the converter marked them, no
// real metal, and light that falls off as TF2's does (half-Lambert). The
// merc stages use these through paintItem and tameMetal; a scene that loads
// its own models gives each material to tfSurface.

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

/**
 * TF2 lights by half-Lambert: a lamp's light wraps round to the side that
 * faces away, (n.l / 2 + 1/2) squared, so a face never falls into black.
 * three's own light stops at the edge; this adds what TF2 has beyond it.
 * Only for lamps on the camera's side: one behind the model is a rim, and
 * wrapped it would wash over the front. Left out where a lamp casts a shadow
 * map, which has already made the side facing away dark.
 */
const HALF_LAMBERT = `#include <lights_physical_pars_fragment>
#ifndef USE_SHADOWMAP
void RE_Direct_HalfLambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	float facing = dot( geometryNormal, directLight.direction );
	float wrapped = facing * 0.5 + 0.5;
	float beyond = wrapped * wrapped - saturate( facing );
	float inFront = smoothstep( -0.2, 0.2, directLight.direction.z );
	reflectedLight.directDiffuse += beyond * inFront * directLight.color * BRDF_Lambert( material.diffuseContribution );
}
#undef RE_Direct
#define RE_Direct RE_Direct_HalfLambert
#endif`;

/** The share of the light on a half-Lambert surface that is drawn: its own
 * glow and what a look lays over it stay as they are. */
const LIGHT_SHARE = `#include <aomap_fragment>
	reflectedLight.directDiffuse *= surfaceLight;
	reflectedLight.indirectDiffuse *= surfaceLight;
	reflectedLight.directSpecular *= surfaceLight;
	reflectedLight.indirectSpecular *= surfaceLight;`;

/** Each renderer's share, 1 until a light mood sets it. */
const shares = new WeakMap<Three.WebGLRenderer, { value: number }>();

/**
 * How much of its light a half-Lambert surface shows on this renderer; its
 * `value` can change at any time. Light that wraps round a merc adds to what
 * the lamps gave him before, and a rig made for less than that turns paint
 * and cloth pale, so its moods take some back here. The map he stands in,
 * the painted looks and real metal have light of their own and keep it.
 */
export function surfaceLight(renderer: Three.WebGLRenderer): { value: number } {
	let share = shares.get(renderer);
	if (!share) {
		share = { value: 1 };
		shares.set(renderer, share);
	}
	return share;
}

/** Every shader step halfLambert made: a material whose step is one of them
 * (its own, or copied from another) is lit already. */
const lit = new WeakSet<Three.Material["onBeforeCompile"]>();

/**
 * Lights a standard material as TF2 does, on top of whatever its shader does
 * already (its paint). Safe to repeat; any other kind of material is left
 * alone. A clone has none of its source's shader steps: do it again there.
 */
export function halfLambert(material: Three.Material): void {
	const { isMeshStandardMaterial } = material as Three.MeshStandardMaterial;
	const before = material.onBeforeCompile;
	if (!isMeshStandardMaterial || lit.has(before)) {
		return;
	}
	const key = material.customProgramCacheKey();
	const step: Three.Material["onBeforeCompile"] = (shader, renderer) => {
		before.call(material, shader, renderer);
		shader.uniforms.surfaceLight = surfaceLight(renderer);
		shader.fragmentShader = `uniform float surfaceLight;\n${shader.fragmentShader
			.replace("#include <lights_physical_pars_fragment>", HALF_LAMBERT)
			.replace("#include <aomap_fragment>", LIGHT_SHARE)}`;
	};
	lit.add(step);
	material.onBeforeCompile = step;
	material.customProgramCacheKey = () => `half-lambert|${key}`;
	material.needsUpdate = true;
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
 * over its colour. What is not blended hides what is behind it: a file that
 * says "blend" loads without that, and soil or glass drawn later would paint
 * over its leaves. One TF2 tints is painted all over: the paint takes the
 * tint's place. */
function applyOwnLook(
	THREE: typeof Three,
	material: Three.MeshStandardMaterial,
	extras: TfMaterialExtras,
	paint?: number
) {
	if (extras.rn_alpha === "test") {
		material.transparent = false;
		material.alphaTest = 0.5;
		material.depthWrite = true;
		material.needsUpdate = true;
	} else if (extras.rn_alpha !== "blend") {
		material.transparent = false;
		material.depthWrite = true;
	}
	const tint = ownTint(extras);
	if (tint !== undefined) {
		material.color.multiply(new THREE.Color(paint ?? tint));
	}
}

/** One material painted, or in its own tint (paintItem). */
function paintMaterial(
	THREE: typeof Three,
	material: Three.Material,
	paint?: number
) {
	const standard = material as Three.MeshStandardMaterial;
	const extras = standard.userData as TfMaterialExtras;
	if (extras.rn_mask) {
		const own = ownTint(extras);
		const tint =
			paint ?? (own === undefined ? WHITE : Number.parseInt(own.slice(1), 16));
		applyPaintMask(standard, new THREE.Color(tint));
	} else {
		applyOwnLook(THREE, standard, extras, paint);
	}
}

/** One material with no real metal, lit as TF2 lights it (tameMetal). */
function tameMaterial(material: Three.Material) {
	const standard = material as Three.MeshStandardMaterial;
	if (standard.isMeshStandardMaterial) {
		standard.metalness = Math.min(standard.metalness, 0.15);
		standard.roughness = Math.max(standard.roughness, 0.55);
		halfLambert(standard);
	}
}

/**
 * TF2 paints an item by its texture's alpha: where alpha is high the colour
 * is multiplied by the paint, elsewhere it is left alone. A material it
 * tints without such a mask takes the paint all over. Unpainted, the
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
			paintMaterial(THREE, material, paint);
		}
	});
}

/**
 * TF2 shades cloth, skin and guns alike, with no real metal: a converted
 * item marked fully metallic would only mirror the room and read black. Its
 * light falls off as TF2's does too. Safe to repeat on shared materials.
 */
export function tameMetal(root: Three.Object3D): void {
	eachMesh(root, (mesh) => {
		mesh.frustumCulled = false;
		for (const material of materialsOf(mesh)) {
			tameMaterial(material);
		}
	});
}

/**
 * A converted model's material as TF2 draws it, for a scene that places its
 * own models: its alpha and tint as marked, no real metal, half-Lambert
 * light. Once per loaded material: the tint is laid over its colour.
 */
export function tfSurface(THREE: typeof Three, material: Three.Material): void {
	paintMaterial(THREE, material);
	tameMaterial(material);
	material.needsUpdate = true;
}

/** A material's copy that keeps what its shader does (three's own clone
 * drops the paint and the light). */
export function cloneSurface(material: Three.Material): Three.Material {
	const copy = material.clone();
	copy.onBeforeCompile = material.onBeforeCompile;
	copy.customProgramCacheKey = material.customProgramCacheKey;
	return copy;
}
