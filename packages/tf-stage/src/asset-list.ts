// Every file the stage can ask the asset folder for, worked out the way the
// stage builds its URLs (./assets): the files it names by class, and the ones
// the indexes name (item catalogs, the BLU skin index, the maps index). The
// live asset check (apps/web/scripts/check-assets.ts) and the manifest test
// use it, so a file the stage can request is never only found by a page.
// No three.js, no fetch.

import {
	catalogUrl,
	classModelUrl,
	clipIndexUrl,
	clipsUrl,
	iconUrl,
	itemModelUrl,
	skinIndexUrl,
	skinTextureUrl,
	stanceUrl,
} from "./assets";
import type { ClassCatalog } from "./catalog";
import type { MapsIndex } from "./maps";
import { mapFileUrl, mapsIndexUrl } from "./maps";

/** The teams with a skin index of their own (RED is the models' own look). */
export const SKIN_TEAMS = ["blu"] as const;

/** The files of one class: model, stand poses, clips and their index, catalog. */
export function classFiles(base: string, cls: string): string[] {
	return [
		classModelUrl(base, cls),
		stanceUrl(base, cls),
		clipsUrl(base, cls),
		clipIndexUrl(base, cls),
		catalogUrl(base, cls),
	];
}

/** The index files every page with a stage can read. */
export function indexFiles(base: string): string[] {
	return [
		mapsIndexUrl(base),
		...SKIN_TEAMS.map((team) => skinIndexUrl(base, team)),
	];
}

/** Item models (the item, a second model, every style's model) and icons. */
export function catalogFiles(base: string, catalog: ClassCatalog): string[] {
	const out = new Set<string>();
	for (const entry of Object.values(catalog.items)) {
		for (const model of [
			entry.m,
			entry.x,
			...Object.values(entry.st ?? {}).map((style) => style.m),
		]) {
			if (model) {
				out.add(itemModelUrl(base, model));
			}
		}
		if (entry.i) {
			out.add(iconUrl(base, entry.i));
		}
	}
	return [...out];
}

/** The textures a team's skin index names. */
export function skinFiles(
	base: string,
	index: { materials: Record<string, { map?: string }> }
): string[] {
	const out = new Set<string>();
	for (const look of Object.values(index.materials)) {
		if (look.map) {
			out.add(skinTextureUrl(base, look.map));
		}
	}
	return [...out];
}

/** Each map's GLB, sky faces and baked light. */
export function mapFiles(base: string, index: MapsIndex): string[] {
	const out = new Set<string>();
	for (const map of index.maps) {
		out.add(mapFileUrl(base, map.file));
		for (const face of map.sky?.faces ?? []) {
			out.add(mapFileUrl(base, face));
		}
		if (map.light) {
			out.add(mapFileUrl(base, map.light.atlas));
			out.add(mapFileUrl(base, map.light.probes));
		}
	}
	return [...out];
}
