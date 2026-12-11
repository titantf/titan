// Reads the drawn triangles of a converted TF2 GLB (a map, a class model)
// without a browser: the file's textures and images are left out before
// three.js parses it, so nothing asks for an <img>. The geometry is the
// same the site draws (meshopt and quantization are decoded by three).

import { readFile } from "node:fs/promises";
import type { Material, Object3D } from "three";
import { InstancedMesh, Matrix4, Mesh, Vector3 } from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const GLB_MAGIC = 0x46_54_6c_67;
const CHUNK_JSON = 0x4e_4f_53_4a;
const HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;
/** Extensions that only matter to textures, which are left out. */
const TEXTURE_EXTENSIONS = new Set([
	"EXT_texture_webp",
	"EXT_texture_avif",
	"KHR_texture_basisu",
	"KHR_texture_transform",
]);

interface GltfJson {
	extensionsRequired?: string[];
	extensionsUsed?: string[];
	images?: unknown[];
	materials?: { name?: string }[];
	samplers?: unknown[];
	textures?: unknown[];
}

function padded(bytes: Uint8Array, fill: number): Uint8Array {
	const rest = bytes.length % 4;
	if (rest === 0) {
		return bytes;
	}
	const out = new Uint8Array(bytes.length + 4 - rest).fill(fill);
	out.set(bytes);
	return out;
}

/** The same GLB with every material reduced to its name and no textures. */
export function withoutTextures(glb: Uint8Array): ArrayBuffer {
	const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
	if (view.getUint32(0, true) !== GLB_MAGIC) {
		throw new Error("Not a GLB file");
	}
	const jsonBytes = view.getUint32(HEADER_BYTES, true);
	if (view.getUint32(HEADER_BYTES + 4, true) !== CHUNK_JSON) {
		throw new Error("The GLB does not start with its JSON chunk");
	}
	const jsonStart = HEADER_BYTES + CHUNK_HEADER_BYTES;
	const json = JSON.parse(
		new TextDecoder().decode(glb.subarray(jsonStart, jsonStart + jsonBytes))
	) as GltfJson;
	json.materials = (json.materials ?? []).map(({ name }) => ({ name }));
	json.textures = undefined;
	json.images = undefined;
	json.samplers = undefined;
	const keep = (name: string) => !TEXTURE_EXTENSIONS.has(name);
	json.extensionsUsed = json.extensionsUsed?.filter(keep);
	json.extensionsRequired = json.extensionsRequired?.filter(keep);

	const head = padded(new TextEncoder().encode(JSON.stringify(json)), 0x20);
	const rest = glb.subarray(jsonStart + jsonBytes);
	const out = new Uint8Array(
		HEADER_BYTES + CHUNK_HEADER_BYTES + head.length + rest.length
	);
	const outView = new DataView(out.buffer);
	outView.setUint32(0, GLB_MAGIC, true);
	outView.setUint32(4, 2, true);
	outView.setUint32(8, out.length, true);
	outView.setUint32(HEADER_BYTES, head.length, true);
	outView.setUint32(HEADER_BYTES + 4, CHUNK_JSON, true);
	out.set(head, jsonStart);
	out.set(rest, jsonStart + head.length);
	return out.buffer;
}

/** Parses a GLB file's geometry, skeleton and clips; materials are blank. */
export async function loadGeometry(path: string): Promise<GLTF> {
	const loader = new GLTFLoader();
	loader.setMeshoptDecoder(MeshoptDecoder);
	const data = withoutTextures(new Uint8Array(await readFile(path)));
	const gltf = await loader.parseAsync(data, "");
	gltf.scene.updateMatrixWorld(true);
	return gltf;
}

export interface Triangle {
	a: Vector3;
	b: Vector3;
	c: Vector3;
	material: string;
}

/** Calls `visit` with every triangle under root, in root's world space;
 * an instanced mesh gives each copy's. The three vectors are reused: copy
 * what must be kept. */
export function eachTriangle(
	root: Object3D,
	visit: (triangle: Triangle) => void
): void {
	const triangle: Triangle = {
		a: new Vector3(),
		b: new Vector3(),
		c: new Vector3(),
		material: "",
	};
	const toWorld = new Matrix4();
	const copy = new Matrix4();
	root.traverse((child) => {
		if (!(child instanceof Mesh)) {
			return;
		}
		const materials: Material[] = Array.isArray(child.material)
			? child.material
			: [child.material];
		triangle.material = materials.at(0)?.name ?? "";
		const copies = child instanceof InstancedMesh ? child.count : 1;
		for (let n = 0; n < copies; n += 1) {
			toWorld.copy(child.matrixWorld);
			if (child instanceof InstancedMesh) {
				child.getMatrixAt(n, copy);
				toWorld.multiply(copy);
			}
			meshTriangles(child, toWorld, triangle, visit);
		}
	});
}

/** Visits each triangle of one mesh, moved by toWorld. */
function meshTriangles(
	mesh: Mesh,
	toWorld: Matrix4,
	triangle: Triangle,
	visit: (triangle: Triangle) => void
): void {
	const position = mesh.geometry.getAttribute("position");
	const index = mesh.geometry.getIndex();
	const count = index ? index.count : position.count;
	const corners = [triangle.a, triangle.b, triangle.c];
	for (let i = 0; i + 2 < count; i += 3) {
		corners.forEach((corner, k) => {
			const at = index ? index.getX(i + k) : i + k;
			corner.fromBufferAttribute(position, at).applyMatrix4(toWorld);
		});
		visit(triangle);
	}
}
