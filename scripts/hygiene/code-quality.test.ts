// Code-quality ratchets (`bun run check:hygiene`, CI "Lint & audit"). Each
// test pins a fix from the r6 quality/API review:
//  - every desktop Tauri command is in the app ACL (else Tauri rejects it);
//  - one copy of the small server helpers (duplicate-key check, regex escape,
//    ObjectId check) and of the Titan+ rule (services/core/badges);
//  - the server reads its environment through the typed ENV;
//  - no empty model stubs;
//  - a workspace declares only dependencies it imports (reviewed runtime-only
//    exceptions are listed).
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const SKIP_DIRS = new Set([
	"node_modules",
	".next",
	".turbo",
	"dist",
	".output",
	".wxt",
	"target",
	"gen",
	".expo",
	"build",
	"out",
]);

function walk(dir: string, ext: RegExp): string[] {
	if (!existsSync(dir)) {
		return [];
	}
	return readdirSync(dir).flatMap((name) => {
		if (SKIP_DIRS.has(name)) {
			return [];
		}
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			return walk(path, ext);
		}
		return ext.test(name) ? [path] : [];
	});
}

// POSIX separators so the allow-lists also match on Windows.
const rel = (path: string) => relative(ROOT, path).replaceAll("\\", "/");

const HANDLER_RE = /generate_handler!\[([\s\S]*?)\]/;
const COMMANDS_RE = /const COMMANDS: &\[&str\] = &\[([\s\S]*?)\];/;
const QUOTED_RE = /"([a-z0-9_]+)"/g;
const SOURCE_EXT = /\.(ts|tsx|js|mjs|cjs|jsx|json|css|mdx|toml|ya?ml)$/;
const TS_EXT = /\.ts$/;
const DUPLICATE_KEY_DEF_RE = /const isDuplicateKey\w* = \(/;
const ESCAPE_REGEX_DEF_RE = /const escapeRegex = \(/;
const OBJECT_ID_DEF_RE = /const OBJECT_ID_RE = /;
const INLINE_PLUS_RE = /plusUntil\??\.getTime\(\)\s*>/;
const MASTER_DEF_RE = /const MASTER_STEAM_ID = /;

describe("desktop Tauri ACL", () => {
	const handlers = (
		HANDLER_RE.exec(read("apps/desktop/src-tauri/src/lib.rs"))?.[1] ?? ""
	)
		.split(",")
		.map((s) => s.trim().split("::").at(-1) ?? "")
		.filter(Boolean)
		.sort();
	const manifest = [
		...(
			COMMANDS_RE.exec(read("apps/desktop/src-tauri/build.rs"))?.[1] ?? ""
		).matchAll(QUOTED_RE),
	]
		.map((m) => m[1] ?? "")
		.sort();
	const permissions = new Set<string>(
		JSON.parse(read("apps/desktop/src-tauri/capabilities/main.json"))
			.permissions
	);

	test("every invoke handler is in build.rs COMMANDS (the app manifest)", () => {
		expect(handlers.length).toBeGreaterThan(10);
		expect(manifest).toEqual(handlers);
	});

	test("every command is granted to the main window", () => {
		const missing = handlers
			.map((c) => `allow-${c.replaceAll("_", "-")}`)
			.filter((p) => !permissions.has(p));
		expect(missing).toEqual([]);
	});
});

const SERVER_FILES = walk(join(ROOT, "apps/server/src"), TS_EXT).filter(
	(p) => !p.endsWith(".test.ts")
);

describe("one implementation of shared server rules", () => {
	const RULES: { allowed: string[]; name: string; re: RegExp }[] = [
		{
			allowed: [],
			name: "duplicate-key check (use @hype/db/lib/errors)",
			re: DUPLICATE_KEY_DEF_RE,
		},
		{
			allowed: [],
			name: "escapeRegex (use @hype/db/lib/text)",
			re: ESCAPE_REGEX_DEF_RE,
		},
		{
			allowed: ["apps/server/src/scripts/test-session.ts"],
			name: "ObjectId regex (use isObjectIdString from @hype/db/lib/text)",
			re: OBJECT_ID_DEF_RE,
		},
		{
			allowed: ["apps/server/src/services/core/badges.ts"],
			name: "inline Titan+ check (use isPlusActive / hasPlus)",
			re: INLINE_PLUS_RE,
		},
		{
			allowed: [],
			name: "second MASTER_STEAM_ID (services/core/badges owns it)",
			re: MASTER_DEF_RE,
		},
	];
	for (const rule of RULES) {
		test(rule.name, () => {
			const offenders = SERVER_FILES.map(rel).filter(
				(p) =>
					!(rule.allowed.includes(p) || p.endsWith("badges.ts")) &&
					rule.re.test(readFileSync(join(ROOT, p), "utf8"))
			);
			expect(offenders).toEqual([]);
		});
	}

	test("the server reads env through ENV, never process.env", () => {
		const allowed = new Set([
			"apps/server/src/test-setup.ts",
			"apps/server/src/services/game/testing/setup.ts",
			"apps/server/src/services/casino/test-helpers.ts",
			"apps/server/src/testing/test-env.ts",
		]);
		const offenders = SERVER_FILES.map(rel).filter(
			(p) =>
				!(allowed.has(p) || p.startsWith("apps/server/src/scripts/")) &&
				readFileSync(join(ROOT, p), "utf8").includes("process.env.")
		);
		expect(offenders).toEqual([]);
	});
});

test("no empty model stubs in packages/db/src/models", () => {
	const stubs = walk(join(ROOT, "packages/db/src/models"), TS_EXT)
		.filter((p) => readFileSync(p, "utf8").trim().endsWith("export {};"))
		.map(rel);
	expect(stubs).toEqual([]);
});

describe("declared dependencies are used", () => {
	/**
	 * Runtime-only / peer / config dependencies that no source file imports
	 * by name (reviewed). Anything else a workspace declares must appear in
	 * its sources.
	 */
	const RUNTIME_ONLY: Record<string, string[]> = {
		"apps/fumadocs": ["react-dom"],
		"apps/native": [
			"@expo/metro-runtime",
			"@gorhom/bottom-sheet",
			"@polar-sh/better-auth",
			"expo-dev-client",
			"expo-font",
			"react-dom",
			"react-native-screens",
			"react-native-svg",
			"react-native-web",
			"react-native-worklets",
			"tailwind-merge",
			"tailwind-variants",
			"zod",
		],
		"apps/web": [
			// Its pages shared with Titan Desktop, imported through `@/` (#677).
			"@hype/site",
			"@polar-sh/sdk",
			"@swc/helpers",
			"babel-plugin-react-compiler",
			"zod",
		],
		"packages/auth": ["mongodb"],
		"packages/ui": ["date-fns", "react-dom"],
	};
	const workspaces = ["apps", "packages"].flatMap((dir) =>
		readdirSync(join(ROOT, dir))
			.map((name) => `${dir}/${name}`)
			.filter((p) => existsSync(join(ROOT, p, "package.json")))
	);

	for (const ws of workspaces) {
		test(ws, () => {
			const pkg = JSON.parse(read(`${ws}/package.json`)) as {
				dependencies?: Record<string, string>;
			};
			const source = walk(join(ROOT, ws), SOURCE_EXT)
				.filter((p) => !p.endsWith("package.json"))
				.map((p) => readFileSync(p, "utf8"))
				.join("\n");
			const allowed = new Set(RUNTIME_ONLY[ws] ?? []);
			const unused = Object.keys(pkg.dependencies ?? {}).filter(
				(dep) =>
					!(
						allowed.has(dep) ||
						source.includes(`"${dep}"`) ||
						source.includes(`'${dep}'`) ||
						source.includes(`${dep}/`)
					)
			);
			expect(unused).toEqual([]);
		});
	}

	test("the root package declares no runtime dependencies", () => {
		const root = JSON.parse(read("package.json")) as {
			dependencies?: Record<string, string>;
		};
		expect(root.dependencies ?? {}).toEqual({});
	});
});
