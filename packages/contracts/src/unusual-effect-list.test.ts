// The effects of Unusual titles (#1449): every kind is on the list, each id
// once, and only titles and building titles can be Unusual.
import { describe, expect, test } from "bun:test";

import {
	UNUSUAL_EFFECTS,
	unusualGameSpec,
	unusualView,
} from "./unusual-effect-list";
import { canBeUnusual, unusualLine, unusualName } from "./unusual-effects";

const GAME_SPEC = /^(hat|taunt|weapon) \w{1,63}$/;

describe("Unusual effect list", () => {
	test("holds hat, taunt and weapon effects, each id once and named", () => {
		const ids = UNUSUAL_EFFECTS.map((effect) => effect.id);
		expect(new Set(ids).size).toBe(ids.length);
		const count = (kind: string) =>
			UNUSUAL_EFFECTS.filter((effect) => effect.kind === kind).length;
		expect(count("hat")).toBeGreaterThanOrEqual(366);
		expect(count("taunt")).toBeGreaterThanOrEqual(209);
		expect(count("weapon")).toBe(4);
		for (const effect of UNUSUAL_EFFECTS) {
			expect(effect.id).toBeGreaterThan(0);
			expect(effect.name).not.toBe("");
			expect(effect.system).not.toBe("");
		}
	});

	test("names an effect by its id, null for anything else", () => {
		expect(unusualView(13)).toEqual({ id: 13, name: "Burning Flames" });
		expect(unusualView(701)).toEqual({ id: 701, name: "Hot" });
		for (const id of [undefined, null, 0, -1, 999_999, "13"]) {
			expect(unusualView(id)).toBeNull();
		}
	});
});

describe("unusualGameSpec", () => {
	test("kind and system, short enough for the plugin", () => {
		expect(unusualGameSpec(13)).toBe("hat superrare_burning1");
		expect(unusualGameSpec(701)).toBe("weapon weapon_unusual_hot_scattergun");
		expect(unusualGameSpec(null)).toBeNull();
		for (const { id } of UNUSUAL_EFFECTS) {
			// unusual-pure.sp: the system in 64 bytes, letters, digits and "_".
			expect(unusualGameSpec(id)).toMatch(GAME_SPEC);
		}
	});
});

describe("Unusual titles", () => {
	test("titles and building titles only", () => {
		expect(canBeUnusual("Player Title")).toBe(true);
		expect(canBeUnusual("Building Title")).toBe(true);
		for (const type of ["Hud Title", "Name Tag", "", null, undefined]) {
			expect(canBeUnusual(type)).toBe(false);
		}
	});

	test("the words", () => {
		const effect = { id: 13, name: "Burning Flames" };
		expect(unusualLine(effect)).toBe("Unusual Effect: Burning Flames");
		expect(unusualName(effect, "Rare Title: Boss")).toBe(
			"Unusual Rare Title: Boss"
		);
		expect(unusualName(null, "Rare Title: Boss")).toBe("Rare Title: Boss");
	});
});
