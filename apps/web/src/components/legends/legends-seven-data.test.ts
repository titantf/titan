import { describe, expect, test } from "bun:test";

import { SEVEN } from "./legends-seven-data";

describe("the seven legends", () => {
	test("are seven, numbered I to VII in order", () => {
		expect(SEVEN.map((l) => l.numeral)).toEqual([
			"I",
			"II",
			"III",
			"IV",
			"V",
			"VI",
			"VII",
		]);
		expect(new Set(SEVEN.map((l) => l.id)).size).toBe(7);
	});

	test("stand on a team and say one real line", () => {
		for (const legend of SEVEN) {
			expect(["red", "blu"]).toContain(legend.team);
			expect(legend.stat.length).toBeGreaterThan(0);
			expect(legend.stat).not.toContain("\u2014");
		}
	});

	test("each legend has a class, a weapon and named items", () => {
		for (const legend of SEVEN) {
			expect(legend.weapons.length).toBeGreaterThan(0);
			for (const item of [...legend.weapons, ...legend.cosmetics]) {
				expect(item.name.length).toBeGreaterThan(0);
				expect(Number.isInteger(item.pick.defindex)).toBe(true);
			}
		}
	});

	test("each has a power in plain words", () => {
		for (const legend of SEVEN) {
			expect(legend.power.name.length).toBeGreaterThan(0);
			expect(legend.power.text.length).toBeGreaterThan(0);
			expect(legend.power.text.length).toBeLessThanOrEqual(200);
			expect(legend.power.text).not.toContain("\u2014");
		}
		expect(new Set(SEVEN.map((l) => l.power.name)).size).toBe(7);
	});

	test("Jun is the Medic with the Kritzkrieg", () => {
		const jun = SEVEN.find((l) => l.id === "jun");
		expect(jun?.cls).toBe("medic");
		expect(jun?.weapons.map((w) => w.pick.defindex)).toContain(35);
		expect(jun?.power.name).toBe("Kritzkrieg");
	});

	test("Eightsheer is the Pyro of the SFM art, Purple Energy and all", () => {
		const eightsheer = SEVEN.find((l) => l.id === "eightsheer");
		expect(eightsheer?.cls).toBe("pyro");
		expect(eightsheer?.cosmetics.map((c) => c.pick.defindex)).toEqual([
			30_305, 31_219, 611,
		]);
		expect(eightsheer?.unusual).toBe(10);
	});

	test("each legend has a poster cut-out and a short stamp", () => {
		for (const legend of SEVEN) {
			expect(legend.tag.length).toBeGreaterThan(0);
			expect(legend.tag.length).toBeLessThanOrEqual(18);
			expect(legend.poster).toBe(`/legends/seven/${legend.id}.webp`);
		}
	});
});
