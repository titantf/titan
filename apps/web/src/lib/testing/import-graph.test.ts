/// <reference types="bun" />
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
	forbiddenImportChains,
	importSpecifiers,
	isInside,
	resolveImport,
	sourceFiles,
} from "./import-graph";

const root = mkdtempSync(join(tmpdir(), "import-graph-"));
const write = (path: string, source: string) => {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), source);
};

write("app/page.tsx", 'import { View } from "@/live/view";\n');
write("live/view.tsx", 'export { helper } from "./helper";\n');
write("live/helper.ts", 'import type { Shape } from "../shared";\n');
write("shared/index.ts", 'export type Shape = { a: 1 };\nimport("../far");\n');
write("far.ts", 'import "react";\nimport "./bad/thing";\n');
write("bad/thing.ts", "export const thing = 1;\n");
write("clean.ts", '// import { x } from "./bad/thing";\nimport "react";\n');
write("live/view.test.ts", 'import "../bad/thing";\n');

const inBad = (file: string) => isInside(join(root, "bad"), file);

afterAll(() => rmSync(root, { force: true, recursive: true }));

describe("import graph", () => {
	test("reads every kind of specifier and skips comments", () => {
		expect(
			importSpecifiers(
				[
					'import a from "a";',
					'import type {\n\tB,\n} from "b";',
					'export * from "c";',
					'import "d";',
					'const e = await import("e");',
					'/* import f from "f"; */',
					'// import g from "g";',
				].join("\n")
			).toSorted()
		).toEqual(["a", "b", "c", "d", "e"]);
	});

	test("resolves the alias, relative paths and index files inside the root", () => {
		const from = join(root, "live/view.tsx");
		expect(resolveImport(from, "./helper", root)).toBe(
			join(root, "live/helper.ts")
		);
		expect(resolveImport(from, "@/shared", root)).toBe(
			join(root, "shared/index.ts")
		);
		expect(resolveImport(from, "react", root)).toBeNull();
		expect(resolveImport(from, "../../outside", root)).toBeNull();
	});

	test("names the shortest chain to a forbidden file", () => {
		expect(
			forbiddenImportChains([join(root, "app/page.tsx")], inBad, root)
		).toEqual([
			[
				"app/page.tsx",
				"live/view.tsx",
				"live/helper.ts",
				"shared/index.ts",
				"far.ts",
				"bad/thing.ts",
			],
		]);
	});

	test("finds nothing from a clean entry, and lists no test files", () => {
		expect(
			forbiddenImportChains([join(root, "clean.ts")], inBad, root)
		).toEqual([]);
		expect(sourceFiles(join(root, "live")).toSorted()).toEqual([
			join(root, "live/helper.ts"),
			join(root, "live/view.tsx"),
		]);
	});
});
