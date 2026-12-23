import { describe, expect, test } from "bun:test";

import { buildCsp } from "./csp";

/** The sources of one directive of a built policy. */
function sources(policy: string, directive: string): string[] {
	const line = policy
		.split("; ")
		.find((entry) => entry.startsWith(`${directive} `));
	return line ? line.split(" ").slice(1) : [];
}

describe("the page policy", () => {
	// three's GLTF loader fetches each model's packed textures from blob:
	// URLs. A merge dropped this once (73f24b668) and every TF2 merc on /sfm
	// and the /loadout builder drew white.
	test("lets the TF2 stage read textures packed in its models", () => {
		for (const dev of [false, true]) {
			expect(sources(buildCsp("nonce", { dev }), "connect-src")).toContain(
				"blob:"
			);
		}
	});

	// Every converted model is meshopt compressed, and three's decoder for it
	// is WebAssembly. Development allows eval, which hid the missing source:
	// on prod no merc loaded on /sfm and the /loadout builder.
	test("lets the 3D stages compile their model decoder, without eval", () => {
		for (const dev of [false, true]) {
			expect(sources(buildCsp("nonce", { dev }), "script-src")).toContain(
				"'wasm-unsafe-eval'"
			);
		}
		expect(sources(buildCsp("nonce"), "script-src")).not.toContain(
			"'unsafe-eval'"
		);
	});

	test("the game's join page runs its own inline script and no site file", () => {
		const policy = buildCsp("nonce", { ownScripts: false });
		expect(sources(policy, "script-src")).toEqual(["'nonce-nonce'"]);
		expect(sources(policy, "style-src")).toContain("'self'");
	});

	test("keeps blob: out of scripts and frames", () => {
		const policy = buildCsp("nonce");
		expect(sources(policy, "script-src")).not.toContain("blob:");
		expect(sources(policy, "frame-src")).not.toContain("blob:");
		expect(sources(policy, "default-src")).toEqual(["'self'"]);
	});
});
