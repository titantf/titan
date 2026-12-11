// Loads a KeyValues file the way the game does: parse, apply conditions,
// then merge every #base (each resolved against its own folder, recursively)
// under the file's root. Used to check a compiled HUD against what TF2 will
// actually see.

import { normalisePath, resolveRelative } from "../paths";
import type { Platform } from "./merge";
import { applyConditions, mergeUnder } from "./merge";
import type { KvPair } from "./model";
import { isBlock } from "./model";
import { parseVdf } from "./parse";

export type ReadText = (path: string) => string | undefined;

export interface ResolvedFile {
	/** Every file read, in load order. */
	loaded: string[];
	/** #base targets that did not exist (the game skips them silently). */
	missing: string[];
	/** The root's pairs after every #base merge. */
	pairs: KvPair[];
}

const MAX_DEPTH = 16;

function load(
	path: string,
	read: ReadText,
	platform: Platform,
	depth: number,
	result: ResolvedFile
): KvPair[] | undefined {
	if (depth > MAX_DEPTH) {
		throw new Error(`#base chain deeper than ${MAX_DEPTH} at ${path}`);
	}
	const text = read(path);
	if (text === undefined) {
		return;
	}
	result.loaded.push(path);
	const doc = parseVdf(text);
	const roots = applyConditions(doc.pairs, platform);
	const root = roots.find(isBlock);
	const target: KvPair[] = root && isBlock(root) ? root.value : [];
	// #include appends separate roots; only #base feeds the root itself.
	for (const directive of doc.directives) {
		if (directive.kind !== "base") {
			continue;
		}
		const included = resolveRelative(path, directive.path);
		const pairs = load(included, read, platform, depth + 1, result);
		if (!pairs) {
			result.missing.push(included);
			continue;
		}
		mergeUnder(target, pairs);
	}
	return target;
}

export function resolveFile(
	path: string,
	read: ReadText,
	platform: Platform = "windows"
): ResolvedFile {
	const result: ResolvedFile = { loaded: [], missing: [], pairs: [] };
	const pairs = load(normalisePath(path), read, platform, 0, result);
	if (!pairs) {
		throw new Error(`File not found: ${path}`);
	}
	result.pairs = pairs;
	return result;
}
