/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { splitVarlockRule, VARLOCK_RULE } from "./varlock-rules";

const STRIP = "/web/varlock-browser-loader.cjs";
const varlock = (browser: boolean) => ({
	loader: "/varlock/loader.cjs",
	options: { browser, bundler: "turbopack" },
});

describe("splitVarlockRule", () => {
	test("Next 16 rule list: the production browser rule runs the stripper after varlock", () => {
		const config = splitVarlockRule(
			{
				turbopack: {
					rules: {
						[VARLOCK_RULE]: [
							{ condition: "browser", loaders: [varlock(true)] },
							{ condition: { not: "browser" }, loaders: [varlock(false)] },
						],
					},
				},
			},
			STRIP
		);
		expect(config.turbopack?.rules?.[VARLOCK_RULE]).toEqual([
			{
				condition: { all: ["browser", { not: "production" }] },
				loaders: [varlock(true)],
			},
			{
				condition: { all: ["browser", "production"] },
				loaders: [STRIP, varlock(true)],
			},
			{ condition: { not: "browser" }, loaders: [varlock(false)] },
		]);
	});

	test("one rule for every context (Next 15 shape) is split the same way", () => {
		const config = splitVarlockRule(
			{
				turbopack: { rules: { [VARLOCK_RULE]: { loaders: [varlock(false)] } } },
			},
			STRIP
		);
		expect(config.turbopack?.rules?.[VARLOCK_RULE]).toEqual([
			{ condition: { not: "browser" }, loaders: [varlock(false)] },
			{
				condition: { all: ["browser", { not: "production" }] },
				loaders: [varlock(false)],
			},
			{
				condition: { all: ["browser", "production"] },
				loaders: [STRIP, varlock(false)],
			},
		]);
	});

	test("a config without varlock's rule is returned as is", () => {
		const config = { turbopack: { rules: {} } };
		expect(splitVarlockRule(config, STRIP)).toBe(config);
	});
});
