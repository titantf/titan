// Splits a class's animation file into one file a clip: reads
// anims/<class>.glb (written by anims.py, meshopt packed), writes
// anims/<class>/<clip>.glb for every clip in it and marks the clip "own" in
// anims/<class>.json, as add_clips.py --own does. The numbers stay as they
// are, so the motion is the same. A page that shows one taunt then loads
// about 40 KB and not the class's 4 MB.
//
// The shared file stays: pages opened before the change still read it, and
// add_clips.py takes the skeleton from it. Copy the class folders to the site
// first and the indexes last. Run it from the repo, after anims.py:
//
//   bun tools/tf-assets/split-clips.ts [folder with anims] [classes, by commas]

import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.argv[2] ?? "E:\\party-tf\\assets\\anims");
const only = process.argv[3]?.split(",");
const repo = process.env.TITAN_REPO ?? resolve(import.meta.dirname, "../..");

const JSON_CHUNK = 0x4e_4f_53_4a;
const BIN_CHUNK = 0x00_4e_49_42;
const GLB_MAGIC = 0x46_54_6c_67;
const MESHOPT = "EXT_meshopt_compression";
/** Bytes of one number, by glTF component type. */
const WIDTH: Record<number, number> = { 5120: 1, 5122: 2, 5126: 4 };
const PARTS: Record<string, number> = { SCALAR: 1, VEC3: 3, VEC4: 4 };

interface Packed {
	buffer: number;
	byteLength: number;
	byteOffset?: number;
	byteStride: number;
	count: number;
	filter?: string;
	mode: string;
}

interface View {
	buffer: number;
	byteLength: number;
	byteOffset?: number;
	byteStride?: number;
	extensions?: Record<string, Packed>;
}

interface Accessor {
	bufferView: number;
	byteOffset?: number;
	componentType: number;
	count: number;
	type: string;
}

interface Animation {
	channels: { sampler: number }[];
	name: string;
	samplers: { input: number; output: number }[];
}

interface Gltf {
	accessors: Accessor[];
	animations: Animation[];
	asset: unknown;
	bufferViews: View[];
	nodes: unknown;
	scene?: number;
	scenes?: unknown;
}

interface Decoder {
	decodeGltfBuffer: (
		target: Uint8Array,
		count: number,
		size: number,
		source: Uint8Array,
		mode: string,
		filter?: string
	) => void;
	ready: Promise<void>;
}

/** The decoder the site plays the files with, from the three.js it uses. */
async function decoder(): Promise<Decoder> {
	const stage = createRequire(join(repo, "packages/tf-stage/package.json"));
	const file = stage.resolve(
		"three/examples/jsm/libs/meshopt_decoder.module.js"
	);
	const { MeshoptDecoder } = await import(pathToFileURL(file).href);
	await MeshoptDecoder.ready;
	return MeshoptDecoder;
}

function readGlb(path: string): { binary: Uint8Array; gltf: Gltf } {
	const data = readFileSync(path);
	const size = data.readUInt32LE(12);
	const at = 20 + size;
	return {
		binary: data.subarray(at + 8, at + 8 + data.readUInt32LE(at)),
		gltf: JSON.parse(data.toString("utf8", 20, at)),
	};
}

/** The bytes of a buffer view, unpacked. */
function openView(packer: Decoder, binary: Uint8Array, view: View) {
	const packed = view.extensions?.[MESHOPT];
	const from = (packed ?? view).byteOffset ?? 0;
	const bytes = binary.subarray(from, from + (packed ?? view).byteLength);
	if (!packed) {
		return { bytes, stride: view.byteStride };
	}
	const out = new Uint8Array(packed.count * packed.byteStride);
	packer.decodeGltfBuffer(
		out,
		packed.count,
		packed.byteStride,
		bytes,
		packed.mode,
		packed.filter
	);
	return { bytes: out, stride: packed.byteStride };
}

function padded(bytes: Buffer, fill: number): Buffer {
	return Buffer.concat([
		bytes,
		Buffer.alloc((4 - (bytes.length % 4)) % 4, fill),
	]);
}

function writeGlb(path: string, gltf: unknown, binary: Buffer) {
	const text = padded(Buffer.from(JSON.stringify(gltf)), 0x20);
	const head = Buffer.alloc(20);
	head.writeUInt32LE(GLB_MAGIC, 0);
	head.writeUInt32LE(2, 4);
	head.writeUInt32LE(28 + text.length + binary.length, 8);
	head.writeUInt32LE(text.length, 12);
	head.writeUInt32LE(JSON_CHUNK, 16);
	const next = Buffer.alloc(8);
	next.writeUInt32LE(binary.length, 0);
	next.writeUInt32LE(BIN_CHUNK, 4);
	writeFileSync(path, Buffer.concat([head, text, next, binary]));
	return 28 + text.length + binary.length;
}

type Views = ReturnType<typeof openView>[];

/** One animation with only its own numbers, on the class's bare skeleton. */
function alone(gltf: Gltf, views: Views, animation: Animation) {
	const accessors: Accessor[] = [];
	const bufferViews: View[] = [];
	const chunks: Buffer[] = [];
	const moved = new Map<number, number>();
	let length = 0;
	const take = (index: number): number => {
		const known = moved.get(index);
		if (known !== undefined) {
			return known;
		}
		const accessor = gltf.accessors[index] as Accessor;
		const { bytes, stride } = views[accessor.bufferView] as Views[number];
		const size =
			(WIDTH[accessor.componentType] ?? 0) * (PARTS[accessor.type] ?? 0);
		if (size === 0) {
			throw new Error(`${animation.name}: unknown kind of number`);
		}
		const raw = Buffer.alloc(size * accessor.count);
		for (let i = 0; i < accessor.count; i += 1) {
			const from = (accessor.byteOffset ?? 0) + i * (stride ?? size);
			raw.set(bytes.subarray(from, from + size), i * size);
		}
		const chunk = padded(raw, 0);
		bufferViews.push({ buffer: 0, byteLength: raw.length, byteOffset: length });
		chunks.push(chunk);
		length += chunk.length;
		const { byteOffset: _, ...kept } = accessor;
		accessors.push({ ...kept, bufferView: bufferViews.length - 1 });
		moved.set(index, accessors.length - 1);
		return accessors.length - 1;
	};
	const samplers = animation.samplers.map((sampler) => ({
		...sampler,
		input: take(sampler.input),
		output: take(sampler.output),
	}));
	const { asset, nodes, scene, scenes } = gltf;
	return {
		binary: Buffer.concat(chunks),
		gltf: {
			accessors,
			animations: [{ ...animation, samplers }],
			asset,
			buffers: [{ byteLength: length }],
			bufferViews,
			nodes,
			scene,
			scenes,
		},
	};
}

const meshopt = await decoder();
const classes = readdirSync(root)
	.filter((name) => name.endsWith(".glb"))
	.map((name) => name.slice(0, -".glb".length))
	.filter((name) => !only || only.includes(name));
for (const cls of classes) {
	const indexPath = join(root, `${cls}.json`);
	const index = JSON.parse(readFileSync(indexPath, "utf8")) as {
		clips: { name: string; own?: boolean }[];
	};
	const { binary, gltf } = readGlb(join(root, `${cls}.glb`));
	const views = gltf.bufferViews.map((view) => openView(meshopt, binary, view));
	const shared = new Map(gltf.animations.map((entry) => [entry.name, entry]));
	mkdirSync(join(root, cls), { recursive: true });
	let total = 0;
	let written = 0;
	for (const clip of index.clips.filter((entry) => !entry.own)) {
		const path = join(root, cls, `${clip.name}.glb`);
		const animation = shared.get(clip.name);
		if (!animation || existsSync(path)) {
			console.log(`${cls}: left ${clip.name}`);
			continue;
		}
		const one = alone(gltf, views, animation);
		total += writeGlb(path, one.gltf, one.binary);
		clip.own = true;
		written += 1;
	}
	writeFileSync(indexPath, JSON.stringify(index, null, "\t"));
	console.log(`${cls}: ${written} clips, ${Math.round(total / 1000)} KB`);
}
