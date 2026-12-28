import { describe, expect, test } from "bun:test";

import { EMBLEM_ART, emblemTileSvg, isEmblem } from "./guild-emblem-art";
import { GUILD_COLORS, GUILD_EMBLEMS, guildInk } from "./guilds-limits";

describe("a guild's emblem as a picture", () => {
	for (const emblem of GUILD_EMBLEMS) {
		test(`${emblem}: all its parts, on every guild colour`, () => {
			for (const color of GUILD_COLORS) {
				const svg = emblemTileSvg(emblem, color) ?? "";
				expect(svg).toContain(`height="82" fill="${color}"`);
				for (const { d, line } of EMBLEM_ART[emblem].parts) {
					const at = svg.indexOf(`d="${d}"`);
					expect(at).toBeGreaterThan(0);
					expect(svg.slice(at, svg.indexOf("/>", at))).toContain(
						line ? color : guildInk(color)
					);
				}
			}
		});
	}

	test("each emblem is its own picture", () => {
		const all = GUILD_EMBLEMS.map((e) => emblemTileSvg(e, "#3b82f6"));
		expect(new Set(all).size).toBe(GUILD_EMBLEMS.length);
	});

	test("an unknown emblem or colour has no picture", () => {
		expect(isEmblem("toString")).toBe(false);
		expect(emblemTileSvg("nope", "#3b82f6")).toBeNull();
		expect(emblemTileSvg("shield", "blue")).toBeNull();
		expect(emblemTileSvg("shield", '#3b82f6"/><script>')).toBeNull();
	});
});
