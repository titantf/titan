// A GLB read from bytes outside the browser, for the checks that build
// mercs from the real asset files (worn-matrix.ts, each repo's tests): the
// images and texture links are taken out, since only a browser decodes
// WebP, and the geometry, skins and bones are left exactly as they are.
// No file access here; the caller reads the bytes.

import type {
	GLTF,
	GLTFLoader,
} from "three/examples/jsm/loaders/GLTFLoader.js";

import type { StageKit } from "./kit";

const GLB_MAGIC = 0x46_54_6c_67;
const JSON_CHUNK = 0x4e_4f_53_4a;
const TEXTURE_SLOTS = [
	"normalTexture",
	"emissiveTexture",
	"occlusionTexture",
] as const;

interface GlbJson {
	extensionsRequired?: string[];
	extensionsUsed?: string[];
	images?: unknown;
	materials?: Record<string, unknown>[];
	samplers?: unknown;
	textures?: unknown;
}

/** A GLB with its images and texture links taken out. */
export function withoutTextures(bytes: Uint8Array): ArrayBuffer {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const jsonLength = view.getUint32(12, true);
	const json = JSON.parse(
		new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))
	) as GlbJson;
	json.images = undefined;
	json.textures = undefined;
	json.samplers = undefined;
	for (const material of json.materials ?? []) {
		const pbr = (material.pbrMetallicRoughness ?? {}) as Record<
			string,
			unknown
		>;
		pbr.baseColorTexture = undefined;
		pbr.metallicRoughnessTexture = undefined;
		for (const slot of TEXTURE_SLOTS) {
			material[slot] = undefined;
		}
	}
	const webp = (name: string) => name !== "EXT_texture_webp";
	json.extensionsUsed = json.extensionsUsed?.filter(webp);
	json.extensionsRequired = json.extensionsRequired?.filter(webp);
	const text = new TextEncoder().encode(JSON.stringify(json));
	const padded = Math.ceil(text.length / 4) * 4;
	const rest = bytes.subarray(20 + jsonLength);
	const out = new Uint8Array(20 + padded + rest.length);
	const outView = new DataView(out.buffer);
	outView.setUint32(0, GLB_MAGIC, true);
	outView.setUint32(4, 2, true);
	outView.setUint32(8, out.length, true);
	outView.setUint32(12, padded, true);
	outView.setUint32(16, JSON_CHUNK, true);
	out.fill(0x20, 20, 20 + padded);
	out.set(text, 20);
	out.set(rest, 20 + padded);
	return out.buffer;
}

const loaders = new WeakMap<StageKit, Promise<GLTFLoader>>();

/** Parses a GLB's bytes with the kit's GLTFLoader (meshopt on), textures
 * left out. */
export async function parseGlb(
	kit: StageKit,
	bytes: Uint8Array
): Promise<GLTF> {
	let loader = loaders.get(kit);
	if (!loader) {
		loader = kit.MeshoptDecoder.ready.then(() =>
			new kit.GLTFLoader().setMeshoptDecoder(kit.MeshoptDecoder)
		);
		loaders.set(kit, loader);
	}
	return (await loader).parseAsync(withoutTextures(bytes), "");
}
