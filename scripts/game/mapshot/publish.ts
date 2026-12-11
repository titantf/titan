/**
 * The output step of the rig: one call per map with its manifest and
 * pictures. The folder publisher writes them under
 * `<root>/maps/<map>/<bspCrc>/`, the same layout as the R2 keys. The uploader
 * (R2 `titan-media-pending` and the capture queue API, built separately with
 * the render machine's token) implements the same interface and is passed to
 * the driver instead (index.ts `runCapture`).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CaptureManifest } from "./manifest";
import { assertMapName, captureKey } from "./manifest";

export interface CapturePicture {
	bytes: Uint8Array;
	contentType: "image/webp";
	/** File name, as in the manifest's `shots[].file`. */
	name: string;
}

export interface CapturePublisher {
	/** Stores one map's run; returns where it went (a folder, a URL) for the log. */
	publish: (
		manifest: CaptureManifest,
		pictures: CapturePicture[]
	) => Promise<string>;
}

const BSP_CRC = /^[0-9a-f]{8}$/u;
const FILE_NAME = /^[a-z0-9-]+\.webp$/u;

/** Checks what every publisher relies on: safe names, and every shot has its picture. */
export function checkRun(
	manifest: CaptureManifest,
	pictures: CapturePicture[]
) {
	assertMapName(manifest.map);
	if (!BSP_CRC.test(manifest.bspCrc)) {
		throw new Error(`bad bspCrc ${JSON.stringify(manifest.bspCrc)}`);
	}
	const names = new Set(pictures.map((p) => p.name));
	for (const p of pictures) {
		if (!FILE_NAME.test(p.name)) {
			throw new Error(`bad picture name ${JSON.stringify(p.name)}`);
		}
	}
	for (const shot of manifest.shots) {
		if (!names.has(shot.file)) {
			throw new Error(`shot ${shot.id} has no picture ${shot.file}`);
		}
	}
	if (
		manifest.overview &&
		!manifest.shots.some((s) => s.id === manifest.overview?.shotId)
	) {
		throw new Error(
			"the overview points at a shot that is not in the manifest"
		);
	}
}

export class FolderPublisher implements CapturePublisher {
	readonly root: string;

	constructor(root: string) {
		this.root = root;
	}

	publish(
		manifest: CaptureManifest,
		pictures: CapturePicture[]
	): Promise<string> {
		checkRun(manifest, pictures);
		const dir = join(
			this.root,
			...captureKey(manifest.map, manifest.bspCrc).split("/")
		);
		mkdirSync(dir, { recursive: true });
		for (const p of pictures) {
			writeFileSync(join(dir, p.name), p.bytes);
		}
		writeFileSync(
			join(dir, "manifest.json"),
			`${JSON.stringify(manifest, null, 2)}\n`
		);
		return Promise.resolve(dir);
	}
}
