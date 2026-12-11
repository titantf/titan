import { describe, expect, test } from "bun:test";

import { lightHere, mapExposure, mercLift } from "../src/lighting";
import { cubeToSh } from "../src/map-probes";

/** A probe's light as map-set.ts hands it over: every face `level`. */
function here(level: number, reaches: number) {
	return {
		sh: cubeToSh(new Array(18).fill(level), 0, 1),
		sun: { intensity: [1.9, 1.7, 1.5] as [number, number, number], reaches },
	};
}

describe("lightHere", () => {
	test("is the probe's even light when the sun does not reach", () => {
		expect(lightHere(here(0.25, 0))).toBeCloseTo(0.25, 2);
	});

	test("adds a share of the sun that reaches the mercs", () => {
		expect(lightHere(here(0.25, 1))).toBeCloseTo(0.25 + 0.3 * 1.9, 2);
		expect(lightHere(here(0.25, 0.5))).toBeCloseTo(0.25 + 0.15 * 1.9, 2);
	});
});

describe("mapExposure", () => {
	test("is 1 in the sun and never under it", () => {
		expect(mapExposure(0.8)).toBe(1);
		expect(mapExposure(3)).toBe(1);
	});

	test("opens up as the room gets darker, to 2 at most", () => {
		expect(mapExposure(0.5)).toBeCloseTo(1.6);
		expect(mapExposure(0.4)).toBe(2);
		expect(mapExposure(0)).toBe(2);
	});
});

describe("mercLift", () => {
	test("leaves a lit room and a day map's shade alone", () => {
		expect(mercLift(0.8)).toBe(1);
		expect(mercLift(0.2)).toBe(1);
		expect(mercLift(0.15)).toBe(1);
	});

	test("lifts the mercs to the floor in a night map's shade", () => {
		expect(0.075 * mercLift(0.075)).toBeCloseTo(0.15);
		expect(0.1 * mercLift(0.1)).toBeCloseTo(0.15);
	});

	test("stops at 2.5 times in the dark", () => {
		expect(mercLift(0.01)).toBe(2.5);
		expect(mercLift(0)).toBe(2.5);
	});
});
