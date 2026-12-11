// TF2 materials for the worn look viewer (engine.ts): reads what the
// converter leaves on each material, preps its textures and builds the game's
// shading, then applies team skin and bodygroups to a loaded model.

import type {
	Material,
	Mesh,
	MeshStandardMaterial,
	Object3D,
	Texture,
	WebGLRenderTarget,
} from "three";
import {
	ClampToEdgeWrapping,
	Color,
	NoColorSpace,
	ShaderMaterial,
	SRGBColorSpace,
	Vector3,
} from "three";
import type { GLTF, GLTFParser } from "three/addons/loaders/GLTFLoader.js";
import { FRAG, RIG, VERT } from "./engine-shaders";

/** What the converter leaves on each material. */
interface Tf2Extras {
	eye?: boolean;
	kv?: Record<string, string | undefined>;
	tex?: {
		bump?: number | null;
		exponent?: number | null;
		warp?: number | null;
	};
}

export interface ModelExtras {
	attachments?: { local: number[]; name: string }[];
	skins?: number[][];
}

const TRIPLE = /(?<red>[\d.]+)\s+(?<green>[\d.]+)\s+(?<blue>[\d.]+)/u;
const HEX6 = /^[0-9a-f]{6}$/iu;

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
	const n = Number.parseFloat(value ?? "");
	return Number.isFinite(n) ? n : fallback;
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

/** The game's shading for one converted material. */
async function tf2Material(
	parser: GLTFParser,
	std: MeshStandardMaterial,
	paint: string | undefined,
	owned: Owned
): Promise<Material> {
	const extras = std.userData as Tf2Extras;
	const kv = extras.kv ?? {};
	const tex = extras.tex ?? {};
	const [bump, warp, exp] = await Promise.all([
		sideTexture(parser, owned, tex.bump, false),
		sideTexture(parser, owned, tex.warp, true, true),
		sideTexture(parser, owned, tex.exponent, false),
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
	on("SELF_ILLUM", kv.$selfillum === "1");
	const blend = std.transparent === true;
	// biome-ignore lint/complexity/useMathMinMax: a NaN or missing alphaTest must become 0, which Math.max would not do
	const cutoff = std.alphaTest > 0 ? std.alphaTest : 0;
	on("USE_ALPHA", blend || cutoff > 0);

	let tint: Color | null = null;
	if (kv.$blendtintbybasealpha === "1" && map) {
		tint =
			paint && HEX6.test(paint)
				? new Color(`#${paint}`)
				: kvColor(kv.$colortint_base ?? kv.$color2);
		on("TINT", tint);
	}
	const ranges = TRIPLE.exec(kv.$phongfresnelranges ?? "");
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
			expMap: { value: exp },
			map: { value: map },
			uAlphaCutoff: { value: cutoff },
			uAmbient: { value: RIG.ambient },
			uFresnelRanges: {
				value: ranges
					? new Vector3(Number(ranges[1]), Number(ranges[2]), Number(ranges[3]))
					: new Vector3(0, 0.5, 1),
			},
			uLightColor: { value: RIG.colors },
			uLightDir: { value: RIG.dirs },
			uOpacity: { value: std.opacity },
			uPhongBoost: { value: phongBoost },
			uPhongExp: { value: phongExp },
			uRimBoost: { value: kvNumber(kv.$rimlightboost, 1) },
			uRimExp: { value: kvNumber(kv.$rimlightexponent, 4) },
			uSpecColor: { value: RIG.spec },
			uTint: { value: tint ?? new Color(1, 1, 1) },
			warpMap: { value: warp },
		},
		vertexShader: VERT,
	});
	owned.materials.add(std);
	owned.materials.add(material);
	return material;
}

/** Team skin, bodygroups and the game's materials for one loaded model. */
export async function prepare(
	gltf: GLTF,
	team: number,
	groups: Record<string, number>,
	paint: string | undefined,
	owned: Owned
): Promise<void> {
	const extras = (gltf.parser.json.extras ?? {}) as ModelExtras;
	const skins = extras.skins ?? [];
	const row = skins[Math.min(team, skins.length - 1)] ?? [];
	const jobs: Promise<void>[] = [];
	gltf.scene.traverse((o) => {
		if (o.userData.bodygroup !== undefined) {
			o.visible =
				Number(groups[o.userData.bodygroup] ?? 0) === o.userData.choice;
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
				.then((m) => tf2Material(gltf.parser, m, paint, owned))
				.then((m) => {
					o.material = m;
				})
		);
	});
	await Promise.all(jobs);
}
