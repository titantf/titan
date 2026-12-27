/// <reference types="bun" />
// Every route ships the site shell. Keep heavy client libraries (cmdk, the
// Better Auth client) out of its static import graph: they load on demand.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SHELL_FILES = [
	"./top-bar.tsx",
	"./command-menu.tsx",
	"./user-menu.tsx",
	"./signed-in-actions.tsx",
	"./steam-sign-in-button.tsx",
	"./app-sidebar.tsx",
	"./nav-list.tsx",
	"./bottom-tabs.tsx",
];

const SOURCE_RE = /\.tsx?$/;
const SHEET_IMPORT_RE = /^import[^;]*from\s+"@hype\/ui\/components\/sheet";/m;
const STATIC_IMPORT_RE = /^import\s[^;]*?from\s+"([^"]+)";/gm;

/** This folder, then its twin in the pages shared with Titan Desktop (#677). */
const SITE_DIR = new URL(
	"../../../../../packages/site/src/components/site/",
	import.meta.url
);

function staticImports(file: string): string[] {
	const own = new URL(file, import.meta.url);
	const url = existsSync(own) ? own : new URL(file, SITE_DIR);
	const source = readFileSync(url, "utf8");
	return [...source.matchAll(STATIC_IMPORT_RE)].map((m) => m[1] ?? "");
}

describe("site shell first-load imports", () => {
	for (const file of SHELL_FILES) {
		test(`${file} does not statically import cmdk or the auth client`, () => {
			const imports = staticImports(file);
			expect(imports).not.toContain("@hype/ui/components/command");
			expect(imports).not.toContain("./command-palette");
			expect(imports).not.toContain("@/lib/auth-client");
		});
	}
});

describe("signed-out shell stays light", () => {
	test("top-bar loads the signed-in widgets with next/dynamic only", () => {
		const imports = staticImports("./top-bar.tsx");
		for (const heavy of [
			"./user-menu",
			"./notifications-bell",
			"./balances",
			"./signed-in-actions",
		]) {
			expect(imports).not.toContain(heavy);
		}
		const source = readFileSync(
			new URL("./top-bar.tsx", import.meta.url),
			"utf8"
		);
		expect(source).toContain('import("./signed-in-actions")');
	});

	test("the rail loads its foot, signed in or out, with next/dynamic only", () => {
		const imports = staticImports("./app-sidebar.tsx");
		for (const heavy of [
			"./user-menu",
			"./balances",
			"./rail-account",
			"./signed-out-footer",
		]) {
			expect(imports).not.toContain(heavy);
		}
		const source = readFileSync(
			new URL("./app-sidebar.tsx", import.meta.url),
			"utf8"
		);
		expect(source).toContain('import("./rail-account")');
		expect(source).toContain('import("./signed-out-footer")');
	});

	test("the rail loads its Customise mode with next/dynamic only", () => {
		expect(staticImports("./app-sidebar.tsx")).not.toContain(
			"./customise-sidebar"
		);
		const source = readFileSync(
			new URL("./app-sidebar.tsx", import.meta.url),
			"utf8"
		);
		expect(source).toContain('import("./customise-sidebar")');
	});

	test("the festive rows load their drawings with next/dynamic only", () => {
		expect(staticImports("./festive-nav.tsx")).not.toContain("./festive-art");
		const source = readFileSync(
			new URL("./festive-nav.tsx", import.meta.url),
			"utf8"
		);
		expect(source).toContain('import("./festive-art")');
	});

	test("the look of an account loads with next/dynamic only", () => {
		const imports = staticImports("./look-sync.tsx");
		for (const heavy of [
			"./account-look",
			"./site-choice-sync",
			"@/components/core/use-player-settings",
		]) {
			expect(imports).not.toContain(heavy);
		}
		const source = readFileSync(
			new URL("./look-sync.tsx", import.meta.url),
			"utf8"
		);
		expect(source).toContain('import("./account-look")');
	});

	test("only lib/auth-client.ts imports @hype/auth/client (Better Auth access control)", () => {
		const offenders: string[] = [];
		const src = fileURLToPath(new URL("../../", import.meta.url));
		const walk = (dir: string) => {
			for (const name of readdirSync(dir)) {
				const path = join(dir, name);
				if (statSync(path).isDirectory()) {
					walk(path);
				} else if (
					SOURCE_RE.test(name) &&
					!name.includes(".test.") &&
					!path.endsWith(join("lib", "auth-client.ts")) &&
					readFileSync(path, "utf8").includes('"@hype/auth/client"')
				) {
					offenders.push(path);
				}
			}
		};
		walk(src);
		walk(fileURLToPath(new URL("../../", SITE_DIR)));
		expect(offenders).toEqual([]);
	});

	test("the phone drawer (Base UI Dialog) is lazy in the sidebar", () => {
		// The package entry sidebar.tsx and every module of sidebar/.
		const components = new URL(
			"../../../../../packages/ui/src/components/",
			import.meta.url
		);
		const sidebarDir = new URL("sidebar/", components);
		const sources = [
			new URL("sidebar.tsx", components),
			...readdirSync(sidebarDir).map((name) => new URL(name, sidebarDir)),
		].map((url) => readFileSync(url, "utf8"));
		for (const source of sources) {
			expect(source).not.toMatch(SHEET_IMPORT_RE);
		}
		const panel = readFileSync(new URL("panel.tsx", sidebarDir), "utf8");
		expect(panel).toContain('import("../sidebar-mobile-sheet")');
	});
});
