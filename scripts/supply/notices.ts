#!/usr/bin/env bun
/**
 * Third-party license notices for the distributed clients (docs/ops/ci.md
 * "Supply chain"): built from what a bundle actually contains, never from a
 * package.json dependency list.
 *
 * - Vite apps (desktop UI, extension via wxt `vite()`): `licenseNotices()`
 *   collects every bundled module under node_modules (JS, CSS, fonts — WXT
 *   runtime code from devDependencies included) and emits
 *   `THIRD_PARTY_NOTICES.txt` next to the bundle. An unknown or disallowed
 *   license fails the build.
 * - Expo (apps/native): `bun scripts/supply/notices.ts native <export-dir>`
 *   reads the `node_modules/<pkg>` entries of the Android export's source map
 *   and writes apps/native/assets/third-party-notices.json (committed,
 *   rendered by Settings → Open-source licenses; CI fails when stale).
 * - Rust (desktop): `bun scripts/supply/notices.ts cargo <src-tauri> <out>`
 *   writes the crate notices from `cargo metadata` (normal deps, the target
 *   platforms only) with each crate's license files.
 * - `bun scripts/supply/notices.ts check <file> <pkg>...` asserts a built
 *   notices file exists and names the given packages (CI, after the builds).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export const NOTICES_FILE = "THIRD_PARTY_NOTICES.txt";
const ROOT = resolve(import.meta.dirname, "../..");

/**
 * SPDX ids (or expressions made only of them) a shipped package may use.
 * Mirrors apps/desktop/src-tauri/deny.toml [licenses].allow, plus OFL-1.1
 * for the bundled fonts and CC-BY-4.0 for caniuse-style data tables.
 */
export const ALLOWED_LICENSES = new Set([
	"0BSD",
	"Apache-2.0",
	"Apache-2.0 WITH LLVM-exception",
	"BlueOak-1.0.0",
	"BSD-2-Clause",
	"BSD-3-Clause",
	"BSL-1.0",
	"CC0-1.0",
	"CC-BY-4.0",
	"CDLA-Permissive-2.0",
	"ISC",
	"MIT",
	"MIT-0",
	"MPL-2.0",
	"OFL-1.1",
	"Python-2.0",
	"Unicode-3.0",
	"Unicode-DFS-2016",
	"Unlicense",
	"Zlib",
]);

export interface PackageNotice {
	license: string;
	name: string;
	/** LICENSE / COPYING / NOTICE texts found in the package (may be empty). */
	texts: string[];
	version: string;
}

const LICENSE_FILE = /^(?:licen[cs]e|copying|notice)(?:\b|[-_.])/iu;
const SPDX_SPLIT = /\s+(?:OR|AND)\s+|[()]/u;
const NODE_MODULES = `${sep}node_modules${sep}`;
const NUL_PREFIX = /^\0/u;
const QUERY = /\?.*$/u;

/** True when every id of an SPDX expression is allowed (OR: any branch). */
export function licenseAllowed(expression: string): boolean {
	const expr = expression.trim();
	if (!expr) {
		return false;
	}
	if (ALLOWED_LICENSES.has(expr)) {
		return true;
	}
	if (expr.includes(" OR ")) {
		return expr
			.replace(/^\(|\)$/gu, "")
			.split(" OR ")
			.some((part) => licenseAllowed(part));
	}
	return expr
		.split(SPDX_SPLIT)
		.map((s) => s.trim())
		.filter(Boolean)
		.every((id) => ALLOWED_LICENSES.has(id));
}

function licenseOf(pkg: Record<string, unknown>): string {
	const field = pkg.license ?? pkg.licenses;
	if (typeof field === "string") {
		return field;
	}
	if (Array.isArray(field)) {
		return field
			.map((l) => (typeof l === "string" ? l : (l as { type?: string }).type))
			.filter(Boolean)
			.join(" OR ");
	}
	if (field && typeof field === "object") {
		return String((field as { type?: string }).type ?? "");
	}
	return "";
}

export function licenseTexts(dir: string): string[] {
	if (!existsSync(dir)) {
		return [];
	}
	return readdirSync(dir)
		.filter((f) => LICENSE_FILE.test(f))
		.sort()
		.map((f) => readFileSync(join(dir, f), "utf8").trim())
		.filter(Boolean);
}

/** The package root (a package.json with name + version) holding `file`. */
export function packageRoot(file: string): string | null {
	const at = file.lastIndexOf(NODE_MODULES);
	if (at === -1) {
		return null;
	}
	let dir = dirname(file);
	const floor = file.slice(0, at + NODE_MODULES.length - 1);
	while (dir.length > floor.length) {
		const manifest = join(dir, "package.json");
		if (existsSync(manifest)) {
			const pkg = JSON.parse(readFileSync(manifest, "utf8")) as {
				name?: string;
				version?: string;
			};
			if (pkg.name && pkg.version) {
				return dir;
			}
		}
		dir = dirname(dir);
	}
	return null;
}

/** One notice per name@version for the node_modules files given. */
export function collectNotices(files: Iterable<string>): PackageNotice[] {
	const roots = new Set<string>();
	for (const raw of files) {
		// Vite/rolldown ids may carry a `\0` prefix or a `?query`.
		const file = raw.replace(NUL_PREFIX, "").replace(QUERY, "");
		const root = packageRoot(file);
		if (root) {
			roots.add(root);
		}
	}
	const byId = new Map<string, PackageNotice>();
	for (const root of roots) {
		const pkg = JSON.parse(
			readFileSync(join(root, "package.json"), "utf8")
		) as Record<string, unknown>;
		const name = String(pkg.name);
		const version = String(pkg.version);
		const id = `${name}@${version}`;
		if (!byId.has(id)) {
			byId.set(id, {
				license: licenseOf(pkg),
				name,
				texts: licenseTexts(root),
				version,
			});
		}
	}
	return [...byId.values()].sort((a, b) =>
		a.name === b.name
			? a.version.localeCompare(b.version)
			: a.name.localeCompare(b.name)
	);
}

/** Packages whose license is missing or outside ALLOWED_LICENSES. */
export function violations(notices: PackageNotice[]): string[] {
	return notices
		.filter((n) => !licenseAllowed(n.license))
		.map((n) => `${n.name}@${n.version}: ${n.license || "no license"}`);
}

export function renderNotices(
	product: string,
	notices: PackageNotice[]
): string {
	const out = [
		`${product} — third-party software notices`,
		"",
		`${product} includes the following third-party packages. Each is listed`,
		"with its version, its license and the license / notice texts it ships",
		"(a text shared by several packages is printed once, at its first use,",
		"and referenced by number after that). Source code of the MPL-2.0",
		"packages is available from the npm registry or crates.io under the",
		"name and version shown.",
		"",
	];
	const printed = new Map<string, number>();
	for (const n of notices) {
		out.push("=".repeat(72), `${n.name} ${n.version}`, `License: ${n.license}`);
		if (n.texts.length === 0) {
			const ids = n.license.split(SPDX_SPLIT).filter((id) => id.trim());
			out.push(
				"",
				`The package ships no license file; the standard terms apply: ${ids
					.map((id) => `https://spdx.org/licenses/${id.trim()}.html`)
					.join(", ")}`
			);
		}
		for (const text of n.texts) {
			const seen = printed.get(text);
			if (seen === undefined) {
				printed.set(text, printed.size + 1);
				out.push("", `[text ${printed.size}]`, text);
			} else {
				out.push("", `[same as text ${seen}]`);
			}
		}
		out.push("");
	}
	return `${out.join("\n")}\n`;
}

/** The structural part of a Vite / Rolldown plugin this needs. */
interface BundleChunk {
	moduleIds?: string[];
	modules?: Record<string, unknown>;
	/** Assets (fonts, images): the source files they were emitted from. */
	originalFileNames?: string[];
	type: string;
}
interface PluginContext {
	emitFile: (file: { fileName: string; source: string; type: "asset" }) => void;
	error: (message: string) => never;
	getModuleIds?: () => Iterable<string>;
}

/**
 * Files seen per notices file in this process: WXT runs one Vite build per
 * entrypoint group into the same output directory, so each build re-emits the
 * union instead of overwriting the previous build's list.
 */
const seenByOutput = new Map<string, Set<string>>();

/**
 * Vite plugin: emits THIRD_PARTY_NOTICES.txt for every node_modules package
 * in the bundle; fails the build on a missing / disallowed license.
 */
export function licenseNotices(options: {
	/** Extra files (e.g. font CSS imported by URL) to account for. */
	extra?: string[];
	fileName?: string;
	product: string;
}) {
	return {
		apply: "build" as const,
		generateBundle(
			this: PluginContext,
			_output: unknown,
			bundle: Record<string, BundleChunk>
		) {
			const key = `${options.product}\0${options.fileName ?? NOTICES_FILE}`;
			const ids = seenByOutput.get(key) ?? new Set<string>(options.extra ?? []);
			seenByOutput.set(key, ids);
			for (const id of this.getModuleIds?.() ?? []) {
				ids.add(id);
			}
			for (const chunk of Object.values(bundle)) {
				const sources =
					chunk.type === "chunk"
						? (chunk.moduleIds ?? Object.keys(chunk.modules ?? {}))
						: (chunk.originalFileNames ?? []);
				for (const id of sources) {
					ids.add(resolve(id));
				}
			}
			const notices = collectNotices(ids);
			const bad = violations(notices);
			if (bad.length > 0) {
				this.error(
					`license-notices: unlicensed or disallowed packages in the bundle:\n  ${bad.join("\n  ")}`
				);
			}
			this.emitFile({
				fileName: options.fileName ?? NOTICES_FILE,
				source: renderNotices(options.product, notices),
				type: "asset",
			});
		},
		name: "hype-license-notices",
	};
}

// --- Expo (source map) ----------------------------------------------------

export interface NativeNotices {
	$comment: string;
	packages: {
		license: string;
		name: string;
		text: number[];
		version: string;
	}[];
	texts: string[];
}

/**
 * Notices for the node_modules sources of an Expo export's source maps.
 * Metro writes sources relative to its server root (the monorepo root, with
 * a leading `/`).
 */
export function nativeNotices(
	exportDir: string,
	serverRoot: string
): NativeNotices {
	const maps: string[] = [];
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(path);
			} else if (entry.name.endsWith(".map")) {
				maps.push(path);
			}
		}
	};
	walk(exportDir);
	if (maps.length === 0) {
		throw new Error(
			`no source maps under ${exportDir} (export with --source-maps)`
		);
	}
	const files = new Set<string>();
	for (const map of maps) {
		const { sourceRoot = "", sources = [] } = JSON.parse(
			readFileSync(map, "utf8")
		) as { sourceRoot?: string; sources?: string[] };
		for (const source of sources) {
			const path = join(sourceRoot, source);
			files.add(existsSync(path) ? path : join(serverRoot, path));
		}
	}
	const notices = collectNotices(files);
	const texts: string[] = [];
	const index = new Map<string, number>();
	const packages = notices.map((n) => ({
		license: n.license,
		name: n.name,
		text: n.texts.map((t) => {
			let i = index.get(t);
			if (i === undefined) {
				i = texts.length;
				texts.push(t);
				index.set(t, i);
			}
			return i;
		}),
		version: n.version,
	}));
	return {
		$comment:
			"Generated by `bun scripts/supply/notices.ts native` from the Android export's source map; do not edit. CI (native-bundle) fails when it is stale.",
		packages,
		texts,
	};
}

// --- Rust (cargo metadata) --------------------------------------------------

interface CargoPackage {
	id: string;
	license: string | null;
	license_file: string | null;
	manifest_path: string;
	name: string;
	source: string | null;
	version: string;
}

/** Crate notices from `cargo metadata` output (third-party crates only). */
export function cargoNotices(metadata: {
	packages: CargoPackage[];
	resolve: { nodes: { id: string }[] } | null;
}): PackageNotice[] {
	const used = new Set(metadata.resolve?.nodes.map((n) => n.id) ?? []);
	return metadata.packages
		.filter((p) => p.source !== null && (used.size === 0 || used.has(p.id)))
		.map((p) => {
			const dir = dirname(p.manifest_path);
			const texts = licenseTexts(dir);
			if (p.license_file) {
				const file = resolve(dir, p.license_file);
				if (existsSync(file) && !texts.length) {
					texts.push(readFileSync(file, "utf8").trim());
				}
			}
			return {
				license: (p.license ?? "").replaceAll("/", " OR "),
				name: p.name,
				texts,
				version: p.version,
			};
		})
		.sort(
			(a, b) =>
				a.name.localeCompare(b.name) || a.version.localeCompare(b.version)
		);
}

// --- CLI ---------------------------------------------------------------------

function fail(message: string): never {
	console.error(`notices: ${message}`);
	process.exit(1);
}

if (import.meta.main) {
	const [command, ...args] = process.argv.slice(2);
	if (command === "check") {
		const [file, ...expected] = args;
		if (!(file && existsSync(file))) {
			fail(`${file ?? "(no file)"} does not exist`);
		}
		const text = readFileSync(file, "utf8");
		const missing = expected.filter((name) => !text.includes(`\n${name} `));
		if (missing.length > 0) {
			fail(`${file} does not list ${missing.join(", ")}`);
		}
		const packages = text.match(/^={72}$/gmu)?.length ?? 0;
		console.log(
			`notices: ${relative(process.cwd(), file)} lists ${packages} packages`
		);
	} else if (command === "native") {
		const [
			exportDir,
			out = join(ROOT, "apps/native/assets/third-party-notices.json"),
		] = args;
		if (!exportDir) {
			fail("usage: native <export-dir> [out]");
		}
		const notices = nativeNotices(exportDir, ROOT);
		const bad = violations(notices.packages.map((p) => ({ ...p, texts: [] })));
		if (bad.length > 0) {
			fail(`disallowed licenses in the native bundle:\n  ${bad.join("\n  ")}`);
		}
		writeFileSync(out, `${JSON.stringify(notices, null, "\t")}\n`);
		console.log(`notices: ${notices.packages.length} packages → ${out}`);
	} else if (command === "cargo") {
		const [crateDir, out] = args;
		if (!(crateDir && out)) {
			fail("usage: cargo <src-tauri> <out>");
		}
		const run = spawnSync(
			"cargo",
			["metadata", "--format-version", "1", "--locked"],
			{
				cwd: crateDir,
				encoding: "utf8",
				maxBuffer: 256 * 1024 * 1024,
				stdio: ["ignore", "pipe", "inherit"],
			}
		);
		if (run.status !== 0) {
			fail("cargo metadata failed");
		}
		const notices = cargoNotices(JSON.parse(run.stdout));
		const bad = violations(notices);
		if (bad.length > 0) {
			fail(`disallowed crate licenses:\n  ${bad.join("\n  ")}`);
		}
		writeFileSync(
			out,
			renderNotices("titan.tf desktop (Rust crates)", notices)
		);
		console.log(`notices: ${notices.length} crates → ${out}`);
	} else {
		fail(
			"usage: check <file> <pkg>... | native <export-dir> [out] | cargo <src-tauri> <out>"
		);
	}
}
