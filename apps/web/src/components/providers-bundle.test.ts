/// <reference types="bun" />
// The providers are part of every route's first load (the shared JS budget,
// scripts/webperf/bundle-budget.ts). The hover cards draw nothing until one
// opens, so they load as chunks of their own after hydration; Skullet's
// settings live in the site and admin shells, whose pages draw skeletons.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const STATIC_IMPORT_RE = /^import\s[^;]*?from\s+"([^"]+)";/gm;

function read(path: string) {
	return readFileSync(new URL(path, import.meta.url), "utf8");
}

function staticImportsOf(code: string) {
	return [...code.matchAll(STATIC_IMPORT_RE)].map((m) => m[1] ?? "");
}

const source = read("./providers.tsx");
const staticImports = staticImportsOf(source);

describe("providers first-load imports", () => {
	for (const lazy of [
		"./items/preview/item-preview-host",
		"./social/profile-hover",
		"@hype/ui/components/sonner",
	]) {
		test(`${lazy} loads with next/dynamic only`, () => {
			expect(staticImports).not.toContain(lazy);
			expect(source).toContain(`import("${lazy}")`);
		});
	}

	test("Skullet is not in the root providers", () => {
		expect(staticImports).not.toContain("./site/skullet");
		expect(source).not.toContain("SiteSkullet");
	});

	for (const layout of [
		"../app/(site)/layout.tsx",
		"../app/(admin)/admin/layout.tsx",
	]) {
		test(`${layout} wraps its shell in SkulletShell`, () => {
			const shell = read(layout);
			expect(staticImportsOf(shell)).toContain(
				"@/components/site/skullet-shell"
			);
			expect(shell).toContain("<SkulletShell>");
		});
	}
});
