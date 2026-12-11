// A small import-graph walker for guard tests: start at some files, follow
// every import the source names (type-only ones too, since the guards are
// about dependency, not about what survives compilation) and report how a
// forbidden file is reached. Only `.ts` / `.tsx` files inside `srcRoot` are
// followed; packages and other files are leaves.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu;
const LINE_COMMENT = /^\s*\/\/.*$/gmu;
/** `import x from "a"`, `import type { X } from "a"`, `export * from "a"`. */
const FROM_SPEC =
	/(?:^|[\s;])(?:import|export)\s[^"'`;]*?\bfrom\s*["'](?<spec>[^"']+)["']/gu;
/** `import "a"` (side effects only). */
const BARE_SPEC = /(?:^|[\s;])import\s*["'](?<spec>[^"']+)["']/gu;
/** `import("a")`. */
const DYNAMIC_SPEC = /\bimport\s*\(\s*["'](?<spec>[^"']+)["']\s*\)/gu;
const SOURCE_FILE = /\.tsx?$/u;
const TEST_FILE = /\.test\.tsx?$/u;

/** Every module specifier a source file names, in source order per kind. */
export function importSpecifiers(source: string): string[] {
	const code = source.replace(BLOCK_COMMENT, "").replace(LINE_COMMENT, "");
	const specs: string[] = [];
	for (const pattern of [FROM_SPEC, BARE_SPEC, DYNAMIC_SPEC]) {
		for (const match of code.matchAll(pattern)) {
			if (match[1]) {
				specs.push(match[1]);
			}
		}
	}
	return specs;
}

/** True when `file` is `dir` itself or anywhere below it. */
export function isInside(dir: string, file: string): boolean {
	const rel = relative(resolve(dir), resolve(file));
	return !(rel.startsWith("..") || isAbsolute(rel));
}

/**
 * The `.ts` / `.tsx` file a specifier points at, or null for packages and
 * anything outside `srcRoot`. `@/` is the alias for `srcRoot`.
 */
export function resolveImport(
	fromFile: string,
	spec: string,
	srcRoot: string
): string | null {
	let base: string;
	if (spec.startsWith("@/")) {
		base = join(srcRoot, spec.slice(2));
	} else if (spec.startsWith("./") || spec.startsWith("../")) {
		base = resolve(dirname(fromFile), spec);
	} else {
		return null;
	}
	const candidates = SOURCE_FILE.test(base)
		? [base]
		: [
				`${base}.ts`,
				`${base}.tsx`,
				join(base, "index.ts"),
				join(base, "index.tsx"),
			];
	const found = candidates.find((c) => existsSync(c) && statSync(c).isFile());
	return found && isInside(srcRoot, found) ? resolve(found) : null;
}

/** Every non-test `.ts` / `.tsx` file below `dir` that `keep` accepts. */
export function sourceFiles(
	dir: string,
	keep: (file: string) => boolean = () => true
): string[] {
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			out.push(...sourceFiles(path, keep));
		} else if (SOURCE_FILE.test(name) && !TEST_FILE.test(name) && keep(path)) {
			out.push(resolve(path));
		}
	}
	return out;
}

/**
 * Walks the graph from `entries` (breadth first) and returns, for each
 * forbidden file reached, the shortest chain of files from an entry to it.
 * Paths in the chains are relative to `srcRoot`, with forward slashes.
 */
export function forbiddenImportChains(
	entries: readonly string[],
	isForbidden: (file: string) => boolean,
	srcRoot: string
): string[][] {
	const parent = new Map<string, string | null>();
	const queue: string[] = [];
	for (const entry of entries) {
		const file = resolve(entry);
		if (!parent.has(file)) {
			parent.set(file, null);
			queue.push(file);
		}
	}
	const hits: string[] = [];
	// The queue grows while it is walked; for...of reads the new entries too.
	for (const file of queue) {
		if (isForbidden(file)) {
			hits.push(file);
			continue;
		}
		for (const spec of importSpecifiers(readFileSync(file, "utf8"))) {
			const next = resolveImport(file, spec, srcRoot);
			if (next && !parent.has(next)) {
				parent.set(next, file);
				queue.push(next);
			}
		}
	}
	const show = (file: string) => relative(srcRoot, file).split("\\").join("/");
	return hits.map((hit) => {
		const chain: string[] = [];
		for (let at: string | null = hit; at; at = parent.get(at) ?? null) {
			chain.unshift(show(at));
		}
		return chain;
	});
}
