import { describe, expect, test } from "bun:test";

import {
	cubeLight,
	cubeToSh,
	probeAt,
	probesFromJson,
	readProbes,
	shIrradiance,
} from "../src/map-probes";
import { DARK, probeFile, WHITE } from "./probe-file";

describe("readProbes", () => {
	test("reads the sun, points, colours and sunlight", () => {
		const probes = readProbes(
			probeFile([
				{ bytes: WHITE, point: [1, 2, 3], sun: true },
				{ bytes: DARK, point: [40, 0, 0], sun: false },
			])
		);
		expect(probes.count).toBe(2);
		expect(probes.sun.intensity).toEqual([2, 2, 2]);
		expect(probes.sun.direction).toEqual([0, -1, 0]);
		expect([...probes.points.slice(0, 3)]).toEqual([1, 2, 3]);
		expect(probes.cubes[0]).toBeCloseTo(1);
		expect(probes.cubes[17]).toBeCloseTo(1);
		expect(probes.cubes[18]).toBe(0);
		expect([...probes.sunlit]).toEqual([1, 0]);
	});

	test("reads the JSON file map_probes.py writes", () => {
		const bytes = new Uint8Array(
			probeFile([{ bytes: WHITE, point: [1, 2, 3], sun: true }])
		);
		const data = btoa(String.fromCharCode(...bytes));
		const probes = probesFromJson({ data, format: "tf-probes", version: 1 });
		expect(probes.count).toBe(1);
		expect(() => probesFromJson({ data, format: "other" })).toThrow();
	});

	test("refuses a file that is not one", () => {
		expect(() => readProbes(new ArrayBuffer(36))).toThrow();
	});
});

describe("probeAt", () => {
	const probes = readProbes(
		probeFile([
			{ bytes: WHITE, point: [0, 0, 0], sun: true },
			{ bytes: DARK, point: [7, 0, 0], sun: false },
		])
	);

	test("a point at a probe takes its light", () => {
		const light = probeAt(probes, [0, 0.05, 0]);
		expect(light?.cube[0]).toBeGreaterThan(0.95);
		expect(light?.sunlit).toBeGreaterThan(0.95);
	});

	test("a point between probes blends them", () => {
		const light = probeAt(probes, [3.5, 0, 0]);
		expect(light?.cube[0]).toBeCloseTo(0.5, 1);
	});

	test("no probe near gives none", () => {
		expect(probeAt(probes, [500, 0, 0])).toBeNull();
	});
});

/** Lit from +y (above) only, brightness 1. */
const ABOVE = [0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0];

describe("cubeLight", () => {
	test("weights each face by the normal's square on its axis", () => {
		expect(cubeLight(ABOVE, [0, 1, 0])).toEqual([1, 1, 1]);
		expect(cubeLight(ABOVE, [0, -1, 0])).toEqual([0, 0, 0]);
		const side = cubeLight(ABOVE, [Math.SQRT1_2, Math.SQRT1_2, 0]);
		expect(side[0]).toBeCloseTo(0.5);
	});
});

describe("cubeToSh", () => {
	test("an even cube lights every way alike, pi times its colour", () => {
		const sh = cubeToSh(new Array(18).fill(0.5), 0.7, 1);
		for (const normal of [
			[1, 0, 0],
			[0, -1, 0],
			[0, 0, 1],
		] as const) {
			expect(shIrradiance(sh, normal)[1]).toBeCloseTo(Math.PI * 0.5, 2);
		}
	});

	test("light from above stays above, and the scale carries", () => {
		const sh = cubeToSh(ABOVE, 0, 2);
		const [up] = shIrradiance(sh, [0, 1, 0]);
		const [down] = shIrradiance(sh, [0, -1, 0]);
		expect(up).toBeGreaterThan(2 * Math.PI * 0.8);
		// Nine coefficients cannot hold a hard cut, so a little rings round.
		expect(down).toBeLessThan(up * 0.15);
		expect(down).toBeGreaterThanOrEqual(0);
	});

	test("a turned map turns its light with it", () => {
		// Lit from the map's +x; the map turned a quarter about y puts +x at -z.
		const east = [1, 1, 1, ...new Array(15).fill(0)];
		const sh = cubeToSh(east, Math.PI / 2, 1);
		expect(shIrradiance(sh, [0, 0, -1])[0]).toBeGreaterThan(2.5);
		expect(shIrradiance(sh, [1, 0, 0])[0]).toBeLessThan(0.6);
	});
});
