// The map list of the servers (`game/server/rotations/*.txt`) as the source of
// a map pack: the pack holds the maps that are played, and no other
// (titantf/titan#3114).
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { ModePack } from "./mode-packs";

const MAP_NAME_RE = /^[a-z0-9_]+$/iu;

/** The map names of a rotation: one a line, `//` starts a comment. */
export function parseRotation(text: string): string[] {
	const names = text
		.split("\n")
		.map((line) => (line.split("//")[0] ?? "").trim().toLowerCase())
		.filter((name) => MAP_NAME_RE.test(name));
	return [...new Set(names)];
}

/**
 * The maps a pack with a `rotation` must hold: the maps of its list with one
 * of its prefixes, without `leaveOutMaps` and the maps of the packs it leaves
 * out (`excluded`, lower-cased paths). Null for a pack without a rotation.
 */
export async function readRotationMaps(
	mode: ModePack,
	game: string | undefined,
	excluded: ReadonlySet<string>
): Promise<string[] | null> {
	if (!mode.rotation) {
		return null;
	}
	if (!game) {
		throw new Error(`${mode.key}: needs the game folder with its map list`);
	}
	const leftOut = new Set(
		(mode.leaveOutMaps ?? []).map((name) => name.toLowerCase())
	);
	const text = await readFile(join(game, mode.rotation), "utf8");
	return parseRotation(text).filter(
		(name) =>
			mode.mapPrefixes.some((prefix) => name.startsWith(prefix)) &&
			!(leftOut.has(name) || excluded.has(`maps/${name}.bsp`))
	);
}
