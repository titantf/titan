/**
 * Third-party SourcePawn includes the titan plugins compile against
 * (game/vendor/includes.json). Walks each game/plugins.txt plugin's include
 * graph in compile.sh order — SourceMod's own include dir first (the stock
 * names listed under `sourcemod` in includes.json, SM 1.12), then the repo's
 * scripting/include — and returns every repo include reached outside
 * `include/titan/` (our own). Every one must be pinned in includes.json
 * (upstream, version, license, sha256): scripts/hygiene/game-includes.test.ts.
 *
 *   bun scripts/game/includes.ts      # print the reached third-party includes
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

import { toPosix } from "../lib/posix-path";
import { listedPlugins, ROOT, SCRIPTING } from "./plugin-deps";

export const INCLUDE_DIR = join(SCRIPTING, "include");
export const MANIFEST = join(ROOT, "game/vendor/includes.json");

export interface IncludeEntry {
	license: string;
	path: string;
	sha256: string;
	upstream: string;
	version: string;
}

export interface IncludesManifest {
	sourcemod: string[];
	thirdParty: IncludeEntry[];
}

const INCLUDE_RE =
	/^\s*#\s*(?:try)?include\s*(?<bracket>[<"])(?<name>[^>"]+)[>"]/u;
const INC_EXT = /\.(?:inc|sp)$/u;

export function readManifest(): IncludesManifest {
	return JSON.parse(readFileSync(MANIFEST, "utf8")) as IncludesManifest;
}

const withInc = (name: string) => (INC_EXT.test(name) ? name : `${name}.inc`);

function resolveFile(candidates: string[]): string | null {
	for (const base of candidates) {
		for (const file of [base, `${base}.inc`, `${base}.sp`]) {
			if (existsSync(file) && statSync(file).isFile()) {
				return file;
			}
		}
	}
	return null;
}

/** Repo include files (relative to scripting/include) reached by the plugins. */
export function reachedIncludes(
	plugins = listedPlugins(),
	stock = new Set(readManifest().sourcemod)
): Set<string> {
	const seen = new Set<string>();
	const reached = new Set<string>();
	const walk = (file: string) => {
		if (seen.has(file)) {
			return;
		}
		seen.add(file);
		if (file.startsWith(`${INCLUDE_DIR}${sep}`)) {
			reached.add(toPosix(relative(INCLUDE_DIR, file)));
		}
		for (const line of readFileSync(file, "latin1").split("\n")) {
			const m = line.match(INCLUDE_RE);
			if (!m) {
				continue;
			}
			const [, bracket, name = ""] = m;
			if (bracket === '"') {
				const local = resolveFile([join(dirname(file), name)]);
				if (local) {
					walk(local);
					continue;
				}
			}
			if (stock.has(withInc(name))) {
				continue; // SourceMod's own include dir wins
			}
			const target = resolveFile([join(INCLUDE_DIR, name)]);
			if (target) {
				walk(target);
			}
		}
	};
	for (const plugin of plugins) {
		walk(join(SCRIPTING, plugin));
	}
	return new Set(
		[...reached].filter((path) => !path.startsWith("titan/")).sort()
	);
}

if (import.meta.main) {
	for (const path of reachedIncludes()) {
		console.log(path);
	}
}
