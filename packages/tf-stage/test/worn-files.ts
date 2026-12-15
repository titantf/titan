// The full served TF2 asset set on disk, as tools/tf-assets writes it
// (classes/<class>.glb, models/<model>.glb, stances/<class>.json,
// items-<class>.json), for the worn matrix. Its folder comes from
// TF_FULL_ASSET_SET (on the asset PC, E:\party-tf\assets); hype keeps no
// GLB or catalog in git, so without it there is nothing to check.

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { TF_CLASSES } from "@hype/tf-equipped";
// biome-ignore lint/performance/noNamespaceImport: merc-build's kit is the three.js namespace itself, as the browser's kit is
import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

import type { ClassCatalog } from "../src/catalog";
import { parseGlb } from "../src/glb-bytes";
import type { StageKit } from "../src/kit";
import type { Stances } from "../src/stance";
import type { WornSet } from "../src/worn-matrix";

/** The environment variable naming the full served set's folder. */
export const FULL_SET_ENV = "TF_FULL_ASSET_SET";

export const FULL_SET = process.env[FULL_SET_ENV] || null;

/** What merc-build and parseGlb need of three.js, outside a browser. */
export const NODE_KIT = {
	cloneSkinned: clone,
	GLTFLoader,
	MeshoptDecoder,
	THREE,
} as unknown as StageKit;

/** Loading and posing the real GLBs: generous, for a busy machine. */
export const GLB_TIMEOUT = 60_000;

const json = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;

/** Whether a file is there: stat, never open, so a file another program
 * reads at that moment still counts. */
export function isFile(path: string): boolean {
	return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

/** The full set in `root` as the matrix reads it. */
export function fullSet(root: string): WornSet {
	const glb = (path: string) => parseGlb(NODE_KIT, readFileSync(path));
	const catalogs = new Map<string, ClassCatalog>();
	return {
		catalog(cls) {
			let catalog = catalogs.get(cls);
			if (!catalog) {
				catalog = json<ClassCatalog>(join(root, `items-${cls}.json`));
				catalogs.set(cls, catalog);
			}
			return catalog;
		},
		classes: TF_CLASSES,
		classModel: (cls) => glb(join(root, "classes", `${cls}.glb`)),
		has: (model) => isFile(join(root, "models", `${model}.glb`)),
		model: (model) => glb(join(root, "models", `${model}.glb`)),
		stances: (cls) => json<Stances>(join(root, "stances", `${cls}.json`)),
	};
}
