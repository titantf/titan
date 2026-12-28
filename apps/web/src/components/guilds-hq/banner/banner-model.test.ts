/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { EMBLEM_ART } from "@hype/contracts/guild-emblem-art";

import { BANNER_PATTERNS, GUILD_COLORS, GUILD_EMBLEMS } from "../types";
import {
	bannerPaints,
	bannerPattern,
	contrast,
	hashText,
	parseHex,
} from "./banner-model";
import { EMBLEM_LABELS } from "./emblems";

describe("banner pattern", () => {
	test("comes from the id, the same every time", () => {
		const a = bannerPattern({ id: "sample-guild-owl" });
		expect(bannerPattern({ id: "sample-guild-owl" })).toBe(a);
		expect(BANNER_PATTERNS as readonly string[]).toContain(a);
		expect(hashText("abc")).toBe(hashText("abc"));
	});

	test("a stored pattern wins over the derived one", () => {
		expect(bannerPattern({ id: "x", pattern: "saltire" })).toBe("saltire");
		expect(bannerPattern({ id: "x", pattern: null })).toBe(
			bannerPattern({ id: "x" })
		);
	});

	test("many ids spread over all five base patterns", () => {
		const seen = new Set(
			Array.from({ length: 200 }, (_, i) => bannerPattern({ id: `f-${i}` }))
		);
		expect(seen.size).toBe(BANNER_PATTERNS.length);
	});
});

describe("banner paints", () => {
	test("every palette colour gets an emblem that reads", () => {
		for (const color of GUILD_COLORS) {
			const paints = bannerPaints(color);
			const field = parseHex(paints.field);
			const ink = parseHex(paints.ink);
			if (paints.darkInk) {
				// A dark charge straight on a light field.
				expect(contrast(ink, field)).toBeGreaterThan(4.5);
			} else {
				// A white charge with a deep outline: the outline carries the edge.
				expect(contrast(ink, parseHex(paints.deep))).toBeGreaterThan(4.5);
				expect(contrast(ink, field)).toBeGreaterThanOrEqual(2);
			}
			// Inner lines must show on the emblem itself.
			expect(contrast(parseHex(paints.line), ink)).toBeGreaterThan(1.9);
		}
	});

	test("only yellow takes the dark emblem", () => {
		const dark = GUILD_COLORS.filter((c) => bannerPaints(c).darkInk);
		expect(dark).toEqual(["#eab308"]);
	});

	test("an unknown colour falls back to slate instead of breaking", () => {
		expect(bannerPaints("nope").field).toBe("#64748b");
	});
});

describe("emblems", () => {
	test("all ten emblem keys have artwork and a name", () => {
		for (const key of GUILD_EMBLEMS) {
			expect(EMBLEM_ART[key].parts.length).toBeGreaterThan(0);
			expect(EMBLEM_LABELS[key]).toBeTruthy();
		}
		expect(Object.keys(EMBLEM_ART)).toHaveLength(GUILD_EMBLEMS.length);
	});
});
