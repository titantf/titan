// Where the stage finds its files. Everything sits under one base URL, laid
// out the way tools/tf-assets writes it:
//
//   <base>/classes/<class>.glb       the nine class models (idle and proud clips)
//   <base>/stances/<class>.json      TF2's stand poses per weapon slot
//   <base>/anims/<class>.glb         TF2's animations per class (anims.py)
//   <base>/anims/<class>.json        their clip index: name, length, loop...
//   <base>/models/<item path>.glb    converted item models, by TF2 model path
//   <base>/icons/<icon path>.webp    backpack icons
//   <base>/items-<class>.json        the item catalog of one class
//   <base>/effects.json              unusual effect names by id
//   <base>/skins/blu.json            what BLU changes per RED material (skins.py)
//   <base>/skins/<texture>.webp      the BLU textures it names
//   <base>/maps/index.json           the TF2 maps a scene can stand in (maps.py)

import { promiseCache } from "./cache";

export const DEFAULT_ASSET_BASE = "/assets/tf";

const TRAILING_SLASHES = /\/+$/u;
const BACKSLASHES = /\\/gu;
const MODELS_PREFIX = /^\/?models\//iu;
const MODEL_EXTENSION = /\.(?:mdl|glb)$/iu;

/** Cleans a base URL: no trailing slash. */
export function assetBase(base: string | undefined): string {
	return (base ?? DEFAULT_ASSET_BASE).replace(TRAILING_SLASHES, "");
}

export function classModelUrl(base: string, cls: string): string {
	return `${base}/classes/${cls}.glb`;
}

export function stanceUrl(base: string, cls: string): string {
	return `${base}/stances/${cls}.json`;
}

export function clipsUrl(base: string, cls: string): string {
	return `${base}/anims/${cls}.glb`;
}

export function clipIndexUrl(base: string, cls: string): string {
	return `${base}/anims/${cls}.json`;
}

/**
 * The GLB of an item, by its TF2 model path under models/ without .mdl,
 * such as "player/items/soldier/soldier_hat". A leading "models/" and a
 * trailing ".mdl" or ".glb" are tolerated.
 */
export function itemModelUrl(base: string, model: string): string {
	const clean = model
		.replace(BACKSLASHES, "/")
		.replace(MODELS_PREFIX, "")
		.replace(MODEL_EXTENSION, "");
	return `${base}/models/${clean}.glb`;
}

export function iconUrl(base: string, icon: string): string {
	return `${base}/icons/${icon}.webp`;
}

export function catalogUrl(base: string, cls: string): string {
	return `${base}/items-${cls}.json`;
}

/** The index of what a team's skin changes, such as skins/blu.json. */
export function skinIndexUrl(base: string, team: string): string {
	return `${base}/skins/${team}.json`;
}

/** A team skin's texture, by its path under TF2's materials/. */
export function skinTextureUrl(base: string, texture: string): string {
	return `${base}/skins/${texture}.webp`;
}

/** JSON files by URL, fetched once a page; a failure is retried next time. */
const jsonFiles = promiseCache(async (url): Promise<unknown> => {
	const answer = await fetch(url);
	if (!answer.ok) {
		throw new Error(`${url}: ${answer.status}`);
	}
	return answer.json();
});

export function fetchJsonOnce<T>(url: string): Promise<T> {
	return jsonFiles.get(url) as Promise<T>;
}
