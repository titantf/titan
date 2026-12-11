/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { stripVarlockForBrowser } =
	require("../../varlock-browser-loader.cjs") as {
		stripVarlockForBrowser: (source: string) => string;
	};

const GUARD =
	"if(!globalThis.__varlockBuildInit){globalThis.__varlockBuildInit=true;require('varlock/env').initVarlockEnv();const __varlock$pc=require('varlock/patch-console');__varlock$pc.patchGlobalConsole();__varlock$pc.patchProcessStreams?.();require('@varlock/nextjs-integration/dynamic-access').initVarlockNextDynamicAccess();}";

describe("varlock browser loader", () => {
	test("drops varlock's server init guard (the exact string its loader prepends)", () => {
		expect(stripVarlockForBrowser(`${GUARD}\nexport const a = 1;`)).toBe(
			"\nexport const a = 1;"
		);
	});

	test("drops an @/env import whose ENV reads were all inlined", () => {
		const out = stripVarlockForBrowser(
			'import { ENV } from "@/env";\n// ENV in a comment\nexport const url = "https://docs";'
		);
		expect(out).not.toContain("@/env");
	});

	test("keeps an @/env import that is still read at runtime", () => {
		const source =
			'import { ENV } from "@/env";\nexport const url = ENV.SOMETHING_DYNAMIC;';
		expect(stripVarlockForBrowser(source)).toBe(source);
	});

	test("matches the guard varlock currently emits", () => {
		// The package's exports map hides dist/: read it from node_modules.
		const loader = readFileSync(
			new URL(
				"../../node_modules/@varlock/nextjs-integration/dist/loader.cjs",
				import.meta.url
			),
			"utf8"
		);
		// If varlock changes its guard, update GUARD_RE in the loader too.
		expect(loader).toContain(GUARD);
	});
});
