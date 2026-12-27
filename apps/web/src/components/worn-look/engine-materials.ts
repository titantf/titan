// TF2 materials for the worn look viewer (engine.ts): reads what the
// converter leaves on each material, preps its textures and builds the game's
// shading, then applies team skin and bodygroups to a loaded model.

import {
	ClampToEdgeWrapping,
	Color,
	LinearFilter,
	type Material,
	type Mesh,
	type MeshStandardMaterial,
	NoColorSpace,
	type Object3D,
	ShaderMaterial,
	SRGBColorSpace,
	type Texture,
	Vector2,
	Vector3,
	type WebGLRenderTarget,
} from "three";
import type { GLTF, GLTFParser } from "three/addons/loaders/GLTFLoader.js";
import { FRAG, RIG, VERT } from "./engine-shaders";

/** What the converter leaves on each material. */
interface Tf2Extras {
	/** The game tints it with $colortint_base (its ItemTintColor proxy). */
	dyed?: boolean;
	eye?: boolean;
	kv?: Record<string, string | undefined>;
	tex?: {
		bump?: number | null;
		/** The six faces of the reflection it always has, in a row. */
		env?: number | null;
		exponent?: number | null;
		/** Where it glows. */
		illum?: number | null;
		warp?: number | null;
	};
}

export interface ModelExtras {
	attachments?: { local: number[]; name: string }[];
	/** The bodygroups that go with a skin, by its number: a rank's laurels. */
	skinGroups?: Record<string, Record<string, number>>;
	skins?: number[][];
}

const TRIPLE = /([\d.]+)\s+([\d.]+)\s+([\d.]+)/;
/** A highlight with a smaller $phongexponent than this is a wide one. */
const WIDE_HIGHLIGHT = 20;
const NOT_NUMBER = /[^\d.-]+/;
const HEX6 = /^[0-9a-f]{6}$/i;

/** A paint or a dye, "rrggbb". */
const hexColor = (hex: string | undefined): Color | null =>
	hex && HEX6.test(hex) ? new Color(`#${hex}`) : null;

/** "{r g b}" is 0 to 255, "[r g b]" is 0 to 1. */
function kvColor(value: string | undefined): Color | null {
	const m = TRIPLE.exec(value ?? "");
	if (!m) {
		return null;
	}
	const scale = value?.includes("{") ? 1 / 255 : 1;
	return new Color().setRGB(
		Number(m[1]) * scale,
		Number(m[2]) * scale,
		Number(m[3]) * scale,
		SRGBColorSpace
	);
}

function kvNumber(value: string | undefined, fallback: number): number {
	const n = Number.parseFloat((value ?? "").replace(NOT_NUMBER, ""));
	return Number.isFinite(n) ? n : fallback;
}

/** "[a b c]" as it is, with no colour space. */
function kvVector(value: string | undefined, fallback: Vector3): Vector3 {
	const m = TRIPLE.exec(value ?? "");
	return m ? new Vector3(Number(m[1]), Number(m[2]), Number(m[3])) : fallback;
}

/**
 * The colour a material is tinted with: a paint, or its own. Where its alpha
 * is no paint mask ("whole") the game tints all of it.
 */
function tintOf(
	{ dyed, eye, kv = {} }: Tf2Extras,
	paint: string | undefined
): { color: Color | null; whole: boolean } {
	const own = kvColor(kv.$colortint_base ?? kv.$color2);
	if (kv.$blendtintbybasealpha === "1") {
		return { color: hexColor(paint) ?? own, whole: false };
	}
	if (eye) {
		return { color: null, whole: true };
	}
	const painted = dyed ? hexColor(paint) : null;
	return {
		color: painted ?? (dyed || kv.$color2 ? own : null),
		whole: true,
	};
}

export const isMesh = (o: Object3D): o is Mesh => (o as Mesh).isMesh === true;

/** Everything a viewer made, so it can be given back to the GPU. */
export interface Owned {
	materials: Set<Material>;
	targets: Set<WebGLRenderTarget>;
	textures: Set<Texture>;
}

async function sideTexture(
	parser: GLTFParser,
	owned: Owned,
	index: number | null | undefined,
	srgb: boolean,
	clamp = false
): Promise<Texture | null> {
	if (index === undefined || index === null) {
		return null;
	}
	const source = (await parser.getDependency("texture", index)) as Texture;
	const t = source.clone();
	t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
	if (clamp) {
		t.wrapS = ClampToEdgeWrapping;
		t.wrapT = ClampToEdgeWrapping;
	}
	t.needsUpdate = true;
	owned.textures.add(source);
	owned.textures.add(t);
	return t;
}

/**
 * The lights that draw the highlights of what has no bright edge. The wider a
 * highlight, the weaker the two lights behind the model: a wide one would
 * cover a whole flat side with white, as on the pet Bus.
 */
function plainHighlights(phongExp: number): Color[] {
	const behind = Math.min(1, phongExp / WIDE_HIGHLIGHT);
	return RIG.specPlain.map((color, light) =>
		light < 2 ? color : color.clone().multiplyScalar(behind)
	);
}

/** The faces of a reflection: a smaller copy would mix those side by side. */
async function facesTexture(
	parser: GLTFParser,
	owned: Owned,
	index: number | null | undefined
): Promise<Texture | null> {
	const faces = await sideTexture(parser, owned, index, true, true);
	if (faces) {
		faces.generateMipmaps = false;
		faces.minFilter = LinearFilter;
	}
	return faces;
}

/** The game's shading for one converted material. */
async function tf2Material(
	parser: GLTFParser,
	std: MeshStandardMaterial,
	paint: string | undefined,
	owned: Owned,
	wash: string | undefined
): Promise<Material> {
	const extras = std.userData as Tf2Extras;
	const kv = extras.kv ?? {};
	const tex = extras.tex ?? {};
	const [bump, warp, exp, illum, env] = await Promise.all([
		sideTexture(parser, owned, tex.bump, false),
		sideTexture(parser, owned, tex.warp, true, true),
		sideTexture(parser, owned, tex.exponent, false),
		sideTexture(parser, owned, tex.illum, false),
		facesTexture(parser, owned, tex.env),
	]);
	const map = std.map ?? null;
	if (map) {
		owned.textures.add(map);
	}
	const defines: Record<string, number> = {};
	const on = (name: string, yes: unknown) => {
		if (yes) {
			defines[name] = 1;
		}
	};
	on("HAS_MAP", map);
	on("HAS_BUMP", bump);
	on("HAS_WARP", warp);
	on("HAS_EXP", exp);
	on("HALF_LAMBERT", kv.$halflambert === "1");
	on("PHONG", kv.$phong === "1");
	on("RIM", kv.$rimlight === "1");
	on("RIM_MASK", kv.$rimmask === "1");
	on("BASE_ALPHA_PHONG_MASK", kv.$basemapalphaphongmask === "1");
	// Its alpha says where it glows, unless another texture does.
	on("SELF_ILLUM", kv.$selfillum === "1" && (illum || !kv.$selfillummask));
	on("HAS_ILLUM", illum);
	on("HAS_ENV", env);
	on("ENV_MASK_BASE", kv.$basealphaenvmapmask === "1");
	const blend = std.transparent === true;
	const cutoff = std.alphaTest > 0 ? std.alphaTest : 0;
	on("USE_ALPHA", blend || cutoff > 0);
	on("GLOW", blend && kv.$additive === "1" && kv.$selfillum === "1");

	const { color: tint, whole } = tintOf(extras, paint);
	on("TINT", map && tint);
	on("TINT_WHOLE", whole);
	const washed = hexColor(wash);
	on("WASH", washed);
	let phongExp = kvNumber(kv.$phongexponent, 20);
	let phongBoost = kvNumber(kv.$phongboost, 1);
	if (extras.eye) {
		// The game has its own eye shader; this stands in for it: a clamped
		// iris and a small wet highlight.
		if (map) {
			map.wrapS = ClampToEdgeWrapping;
			map.wrapT = ClampToEdgeWrapping;
			map.needsUpdate = true;
		}
		defines.PHONG = 1;
		phongExp = 90;
		phongBoost = 1.6;
	}
	const material = new ShaderMaterial({
		// Takes the renderer's cut plane (the head view); none elsewhere.
		clipping: true,
		defines,
		depthWrite: !blend,
		fragmentShader: FRAG,
		side: std.side,
		transparent: blend,
		uniforms: {
			bumpMap: { value: bump },
			envMap: { value: env },
			expMap: { value: exp },
			illumMap: { value: illum },
			map: { value: map },
			uAlphaCutoff: { value: cutoff },
			uAmbient: { value: RIG.ambient },
			uEnvLook: {
				value: new Vector2(
					kvNumber(kv.$envmapcontrast, 0),
					kvNumber(kv.$envmapsaturation, 1)
				),
			},
			uEnvTint: { value: kvVector(kv.$envmaptint, new Vector3(1, 1, 1)) },
			uFresnelRanges: {
				value: kvVector(kv.$phongfresnelranges, new Vector3(0, 0.5, 1)),
			},
			uLightColor: { value: RIG.colors },
			uLightDir: { value: RIG.dirs },
			uOpacity: { value: std.opacity },
			uPhongBoost: { value: phongBoost },
			uPhongExp: { value: phongExp },
			uRimBoost: { value: kvNumber(kv.$rimlightboost, 1) },
			uRimExp: { value: kvNumber(kv.$rimlightexponent, 4) },
			uSpecColor: {
				value: defines.RIM ? RIG.spec : plainHighlights(phongExp),
			},
			uTint: { value: tint ?? new Color(1, 1, 1) },
			uWash: { value: washed ?? new Color(1, 1, 1) },
			warpMap: { value: warp },
		},
		vertexShader: VERT,
	});
	owned.materials.add(std);
	owned.materials.add(material);
	return material;
}

/**
 * Team skin, bodygroups and the game's materials for one loaded model. `wash`
 * tints all of it, as the game tints a pet.
 */
export async function prepare(
	gltf: GLTF,
	team: number,
	groups: Record<string, number>,
	paint: string | undefined,
	owned: Owned,
	wash?: string
): Promise<void> {
	const extras = (gltf.parser.json.extras ?? {}) as ModelExtras;
	const skins = extras.skins ?? [];
	const row = skins[Math.min(team, skins.length - 1)] ?? [];
	const shown = { ...extras.skinGroups?.[team], ...groups };
	const jobs: Promise<void>[] = [];
	gltf.scene.traverse((o) => {
		if (o.userData.bodygroup !== undefined) {
			o.visible =
				Number(shown[o.userData.bodygroup] ?? 0) === o.userData.choice;
		}
		if (!isMesh(o)) {
			return;
		}
		o.frustumCulled = false;
		const index = row[o.geometry.userData.skinref as number];
		const base =
			index === undefined
				? Promise.resolve(o.material as MeshStandardMaterial)
				: (gltf.parser.getDependency(
						"material",
						index
					) as Promise<MeshStandardMaterial>);
		jobs.push(
			base
				.then((m) => tf2Material(gltf.parser, m, paint, owned, wash))
				.then((m) => {
					o.material = m;
				})
		);
	});
	await Promise.all(jobs);
}
