/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { EMBLEM_ART } from "@hype/contracts/guild-emblem-art";

import { GUILD_EMBLEMS } from "../types";
import { emblemSvg } from "./emblem-svg";

describe("an emblem as one-colour artwork", () => {
	test("every emblem keeps all its parts", () => {
		for (const emblem of GUILD_EMBLEMS) {
			const svg = emblemSvg(emblem);
			for (const { d } of EMBLEM_ART[emblem].parts) {
				expect(svg).toContain(`d="${d}"`);
			}
		}
	});

	test("inner lines are cut out after the shapes", () => {
		const svg = emblemSvg("shield");
		expect(svg.indexOf("#fff")).toBeLessThan(svg.indexOf("#000"));
		expect(emblemSvg("bolt")).not.toContain("#000");
	});

	test("an unknown emblem is the shield", () => {
		expect(emblemSvg("nope")).toBe(emblemSvg("shield"));
	});
});
