// Reads a compiled HUD the way TF2 does: the HUD folder first, then the
// game's own files, with conditions and #base applied.

import type { CompiledHud } from "../src/compile/compile";
import type { KvPair } from "../src/vdf/model";
import { findPath, findValue } from "../src/vdf/model";
import { resolveFile } from "../src/vdf/resolve";
import { testBase } from "./base";

export function gameRead(
	hud: CompiledHud
): (path: string) => string | undefined {
	return (path) => {
		const own = hud.files.get(path);
		if (typeof own === "string") {
			return own;
		}
		return testBase().read(path);
	};
}

/** The panel's keys as the game ends up with them. */
export function seenPanel(
	hud: CompiledHud,
	file: string,
	panel: readonly string[]
): KvPair[] | undefined {
	return findPath(resolveFile(file, gameRead(hud)).pairs, panel);
}

export function seenValue(
	hud: CompiledHud,
	file: string,
	panel: readonly string[],
	key: string
): string | undefined {
	const block = seenPanel(hud, file, panel);
	return block ? findValue(block, key) : undefined;
}

export function text(hud: CompiledHud, path: string): string {
	const content = hud.files.get(path);
	if (typeof content !== "string") {
		throw new Error(`${path} is not a text file of the HUD`);
	}
	return content;
}
