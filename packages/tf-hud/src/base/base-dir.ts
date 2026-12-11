// The default HUD the compiler builds on: TF2's own files, extracted once from
// the game's VPKs by tools/hud-base.ts (this package) into a folder outside git.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { normalisePath } from "../paths";
import { decodeText } from "../vdf/text";

/** Written next to the extracted files. */
export const HUD_BASE_MANIFEST = "manifest.json";

/** Where tools/hud-base.ts puts the base on the team's machines. */
export const DEFAULT_HUD_BASE_DIR = "E:/party-tf/hud-base";

/** False until the base was extracted into this folder. */
export function hudBaseExists(dir: string): boolean {
	return existsSync(join(dir, HUD_BASE_MANIFEST));
}

export interface HudBaseManifest {
	extractedAt: string;
	/** Game path to the archive it came from. */
	files: Record<string, string>;
	/** TF2's PatchVersion from steam.inf at extraction time. */
	patchVersion: string;
}

export interface HudBase {
	has: (path: string) => boolean;
	patchVersion: string;
	paths: () => string[];
	/** The text of one default file, by lower case game path. */
	read: (path: string) => string | undefined;
}

/**
 * True for a game path the base may hold: relative, already in the form
 * normalisePath gives (lower case, forward slashes, no "." or ".."), and with
 * no drive letter. Only such paths are joined to the base folder, so no read
 * can leave it.
 */
export function isBaseFilePath(path: string): boolean {
	if (path === "" || path.includes(":")) {
		return false;
	}
	try {
		return normalisePath(path) === path;
	} catch {
		return false;
	}
}

/**
 * Opens an extracted base folder; throws when it was never extracted or when
 * its manifest names a path outside the folder.
 */
export function openHudBaseDir(dir: string): HudBase {
	const manifestPath = join(dir, HUD_BASE_MANIFEST);
	if (!hudBaseExists(dir)) {
		throw new Error(
			`No HUD base at ${dir}. Run: bun packages/tf-hud/tools/hud-base.ts --out ${dir}`
		);
	}
	const manifest = JSON.parse(
		readFileSync(manifestPath, "utf8")
	) as HudBaseManifest;
	const known = new Set(Object.keys(manifest.files));
	for (const path of known) {
		if (!isBaseFilePath(path)) {
			throw new Error(
				`The HUD base manifest in ${dir} lists a path outside the folder: ${path}`
			);
		}
	}
	const cache = new Map<string, string>();

	function read(path: string): string | undefined {
		const key = normalisePath(path);
		if (!known.has(key)) {
			return;
		}
		let text = cache.get(key);
		if (text === undefined) {
			text = decodeText(readFileSync(join(dir, key)));
			cache.set(key, text);
		}
		return text;
	}

	return {
		has: (path) => known.has(normalisePath(path)),
		patchVersion: manifest.patchVersion,
		paths: () => [...known],
		read,
	};
}
