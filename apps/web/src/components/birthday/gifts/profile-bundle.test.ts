/// <reference types="bun" />
// The profile (/u/[steamId]) is the heaviest route of the first-load budget
// (scripts/webperf/bundle-budget.ts). Its static import graph may reach only
// the small gift modules a profile without presents needs; the presents list,
// the unwrap, the wrap art and the gift stylesheets load with next/dynamic
// (received-presents-slot.tsx, banner-gift-action-lazy.tsx).
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../../", import.meta.url));
const PAGE = join(SRC, "app", "(site)", "u", "[steamId]", "page.tsx");
const GIFTS = join(SRC, "components", "birthday", "gifts");

/** `import x from "y"`, `import "y"` and `export ... from "y"`, not `import type`. */
const STATIC_RE =
	/^(?:import(?!\s+type\s)(?:\s[^;]*?\sfrom)?|export(?!\s+type\s)\s[^;]*?\sfrom)\s+"([^"]+)";/gm;
const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

function resolveImport(from: string, spec: string): string | null {
	let base: string;
	if (spec.startsWith("@/")) {
		base = join(SRC, spec.slice(2));
	} else if (spec.startsWith(".")) {
		base = resolve(dirname(from), spec);
	} else {
		return null;
	}
	for (const ext of EXTENSIONS) {
		const path = base + ext;
		if (existsSync(path) && statSync(path).isFile()) {
			return path;
		}
	}
	return null;
}

/** Every app file the page reaches through static imports. */
function staticGraph(entry: string): Set<string> {
	const seen = new Set<string>();
	const queue = [entry];
	while (queue.length > 0) {
		const file = queue.pop() as string;
		if (seen.has(file)) {
			continue;
		}
		seen.add(file);
		if (file.endsWith(".css")) {
			continue;
		}
		const source = readFileSync(file, "utf8");
		for (const match of source.matchAll(STATIC_RE)) {
			const next = resolveImport(file, match[1] ?? "");
			if (next) {
				queue.push(next);
			}
		}
	}
	return seen;
}

const giftFiles = (graph: Set<string>) =>
	[...graph]
		.filter((f) => f.startsWith(GIFTS + sep))
		.map((f) => relative(GIFTS, f).split(sep).join("/"))
		.sort();

describe("profile first load", () => {
	const graph = staticGraph(PAGE);

	test("the walk reaches the profile's own parts", () => {
		expect(
			graph.has(join(SRC, "components", "birthday", "birthday-banner.tsx"))
		).toBe(true);
		expect(graph.has(join(GIFTS, "received-presents-slot.tsx"))).toBe(true);
	});

	test("reaches only the small gift modules, never the presents chunk", () => {
		expect(giftFiles(graph)).toEqual([
			"banner-gift-action-lazy.tsx",
			"presents-shown.ts",
			"received-presents-slot.tsx",
			"use-birthday-friends.ts",
		]);
	});

	test("the presents and the banner's gift action load on demand", () => {
		const slot = readFileSync(
			join(GIFTS, "received-presents-slot.tsx"),
			"utf8"
		);
		expect(slot).toContain('import("./received-presents")');
		const action = readFileSync(
			join(GIFTS, "banner-gift-action-lazy.tsx"),
			"utf8"
		);
		expect(action).toContain('import("./banner-gift-action")');
	});
});
