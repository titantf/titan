// Every third-party include the titan plugins compile against is pinned in
// game/vendor/includes.json (upstream, version, license, sha256): an unlisted
// include, a changed file or a stale entry fails.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { INCLUDE_DIR, reachedIncludes, readManifest } from "../game/includes";
import { sourcemodIncludeTable } from "../game/plugin-deps";

const manifest = readManifest();

describe("vendored SourcePawn includes", () => {
	test("every reached third-party include is listed, and nothing else", () => {
		expect([...reachedIncludes()]).toEqual(
			manifest.thirdParty.map((e) => e.path).sort()
		);
	});

	test("listed includes match their sha256 and carry provenance", () => {
		for (const entry of manifest.thirdParty) {
			const hash = createHash("sha256")
				.update(readFileSync(join(INCLUDE_DIR, entry.path)))
				.digest("hex");
			expect(hash, entry.path).toBe(entry.sha256);
			expect(entry.upstream, entry.path).toStartWith("https://");
			expect(entry.license, entry.path).toBeTruthy();
			expect(entry.version, entry.path).toBeTruthy();
		}
	});

	test("SourceMod's own includes shadow the repo copies (compile.sh order)", () => {
		// The SM 1.10 copies (core.inc, sdktools.inc, …) live in
		// scripting/legacy/include (never on the include path), so no repo
		// include can stand in for a stock one.
		expect(manifest.sourcemod).toContain("sourcemod.inc");
		const stock = new Set(manifest.sourcemod);
		const reached = [...reachedIncludes(undefined, new Set())];
		expect(reached.filter((f) => stock.has(f))).toEqual([]);
		expect(reachedIncludes().has("sdktools.inc")).toBe(false);
	});

	test("the stock list is the pinned compiler's include list", () => {
		// game/vendor/sourcemod-includes.json (scripts/game/plugin-deps.ts) is
		// checked against the fetched compiler in CI (`game:includes`).
		expect([...manifest.sourcemod].sort()).toEqual(
			Object.keys(sourcemodIncludeTable()).sort()
		);
	});
});
