// Third-party license notices of the distributed clients
// (scripts/supply/notices.ts): license checks, collection from bundle module
// ids, rendering, the Vite plugin, and the CI wiring that ships them.
import { describe, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
	cargoNotices,
	collectNotices,
	licenseAllowed,
	licenseNotices,
	NOTICES_FILE,
	renderNotices,
	violations,
} from "../supply/notices";

const ROOT = join(import.meta.dir, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const fromDesktop = createRequire(join(ROOT, "apps/desktop/package.json"));
const reactEntry = fromDesktop.resolve("react");

describe("license checks", () => {
	test("SPDX expressions", () => {
		expect(licenseAllowed("MIT")).toBe(true);
		expect(licenseAllowed("(MIT OR GPL-3.0)")).toBe(true);
		expect(licenseAllowed("Apache-2.0 OR MIT")).toBe(true);
		expect(licenseAllowed("MIT AND Zlib")).toBe(true);
		expect(licenseAllowed("GPL-3.0")).toBe(false);
		expect(licenseAllowed("MIT AND GPL-3.0")).toBe(false);
		expect(licenseAllowed("")).toBe(false);
		expect(licenseAllowed("UNLICENSED")).toBe(false);
	});

	test("violations name the package", () => {
		expect(
			violations([
				{ license: "MIT", name: "ok", texts: [], version: "1.0.0" },
				{ license: "", name: "bad", texts: [], version: "2.0.0" },
			])
		).toEqual(["bad@2.0.0: no license"]);
	});
});

describe("collection and rendering", () => {
	test("module ids resolve to their package with its license text", () => {
		const notices = collectNotices([
			reactEntry,
			`\0${reactEntry}?commonjs-proxy`,
			"/repo/src/app.tsx",
		]);
		expect(notices).toHaveLength(1);
		expect(notices[0]?.name).toBe("react");
		expect(notices[0]?.license).toBe("MIT");
		expect(notices[0]?.texts.join("")).toContain(
			"Permission is hereby granted"
		);
	});

	test("shared texts are printed once and referenced", () => {
		const text = "Same license text";
		const out = renderNotices("App", [
			{ license: "MIT", name: "a", texts: [text], version: "1.0.0" },
			{ license: "MIT", name: "b", texts: [text], version: "1.0.0" },
			{ license: "ISC", name: "c", texts: [], version: "1.0.0" },
		]);
		expect(out.split(text)).toHaveLength(2);
		expect(out).toContain("[same as text 1]");
		expect(out).toContain("https://spdx.org/licenses/ISC.html");
		expect(out).toContain("\nb 1.0.0\n");
	});

	test("cargo crates: third-party only, `/` alternatives become OR", () => {
		const notices = cargoNotices({
			packages: [
				{
					id: "a",
					license: "MIT/Apache-2.0",
					license_file: null,
					manifest_path: "/nonexistent/a/Cargo.toml",
					name: "a",
					source: "registry+https://github.com/rust-lang/crates.io-index",
					version: "1.0.0",
				},
				{
					id: "local",
					license: null,
					license_file: null,
					manifest_path: "/nonexistent/app/Cargo.toml",
					name: "titan-desktop",
					source: null,
					version: "0.1.0",
				},
			],
			resolve: { nodes: [{ id: "a" }, { id: "local" }] },
		});
		expect(notices.map((n) => `${n.name} ${n.license}`)).toEqual([
			"a MIT OR Apache-2.0",
		]);
	});
});

describe("the Vite plugin", () => {
	const run = (ids: string[]) => {
		const emitted: { fileName: string; source: string }[] = [];
		const plugin = licenseNotices({ product: `Test ${Math.random()}` });
		plugin.generateBundle.call(
			{
				emitFile: (f) => emitted.push(f),
				error: (message: string) => {
					throw new Error(message);
				},
			},
			{},
			{ "index.js": { moduleIds: ids, type: "chunk" } }
		);
		return emitted;
	};

	test("emits THIRD_PARTY_NOTICES.txt for the bundled packages", () => {
		const [file] = run([reactEntry, "/src/main.tsx"]);
		expect(file?.fileName).toBe(NOTICES_FILE);
		expect(file?.source).toContain("\nreact 19.");
	});

	test("fails the build on a package without an allowed license", () => {
		const dir = join(
			mkdtempSync(join(tmpdir(), "notices-")),
			"node_modules/gpl-pkg"
		);
		mkdirSync(dir, { recursive: true });
		writeFileSync(
			join(dir, "package.json"),
			JSON.stringify({ license: "GPL-3.0", name: "gpl-pkg", version: "1.0.0" })
		);
		try {
			expect(() => run([join(dir, "index.js")])).toThrow(
				"gpl-pkg@1.0.0: GPL-3.0"
			);
		} finally {
			rmSync(dirname(dirname(dir)), { force: true, recursive: true });
		}
	});
});

describe("every distributed client ships its notices", () => {
	test("CI checks the desktop UI / extension builds and the native notices", () => {
		const ci = read(".github/workflows/ci.yml");
		expect(ci).toContain("run: bun run check:notices");
		const full = read(".github/workflows/ci-full.yml");
		expect(full).toContain("--source-maps");
		expect(full).toContain(
			"git diff --exit-code apps/native/assets/third-party-notices.json"
		);
		const scripts = JSON.parse(read("package.json")).scripts as Record<
			string,
			string
		>;
		for (const out of [
			"apps/desktop/dist/",
			"apps/extension/.output/chrome-mv3/",
			"apps/extension/.output/firefox-mv2/",
		]) {
			expect(scripts["check:notices"]).toContain(`${out}${NOTICES_FILE}`);
		}
	});

	test("the Vite configs use the plugin", () => {
		expect(read("apps/desktop/vite.config.ts")).toContain("licenseNotices(");
		expect(read("apps/extension/wxt.config.ts")).toContain("licenseNotices(");
	});

	test("the native notices list the bundle's core packages", () => {
		const native = JSON.parse(
			read("apps/native/assets/third-party-notices.json")
		) as { packages: { license: string; name: string }[] };
		const names = native.packages.map((p) => p.name);
		expect(names).toEqual(expect.arrayContaining(["react", "react-native"]));
		expect(
			violations(native.packages.map((p) => ({ ...p, texts: [], version: "" })))
		).toEqual([]);
		expect(read("apps/native/app/(tabs)/me.tsx")).toContain(
			"/settings/licenses"
		);
	});
});
