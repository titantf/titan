/// <reference types="bun" />
// metro.config.js must load the way Metro loads it: with Node's `import()`.
// `import.meta` in the file makes Node treat it as ESM, where its
// `require`/`module.exports` throw — nothing bundles on any platform
// (native-metro-config-esm).
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const CONFIG = pathToFileURL(join(import.meta.dir, "..", "metro.config.js"));

describe("metro.config.js", () => {
	test("loads with Node's dynamic import (as Metro does)", () => {
		const script = `const m = await import(${JSON.stringify(CONFIG.href)}); const c = m.default ?? m; if (typeof c !== "object" || !c.resolver || !c.transformer) { throw new Error("not a Metro config"); } console.log("ok");`;
		const result = spawnSync("node", ["--input-type=module", "-e", script], {
			cwd: join(import.meta.dir, ".."),
			env: {
				// The varlock integration validates .env.schema on load.
				EXPO_PUBLIC_SERVER_URL: "http://localhost:3000",
				EXPO_PUBLIC_SITE_URL: "http://localhost:3001",
				...process.env,
				CI: "1",
			},
		});
		const stderr = String(result.stderr);
		expect(stderr).not.toContain("require is not defined");
		expect(result.status, stderr).toBe(0);
		expect(String(result.stdout)).toContain("ok");
	}, 60_000);
});
