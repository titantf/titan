/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { MapHeatPoint } from "@hype/contracts/maps";
import type { Placement } from "./heat";
import {
	binPoints,
	buildHeatLayers,
	cellStrength,
	layerIsEmpty,
	worldToPicture,
} from "./heat";

// A 1024 px overview whose top-left corner is world (-4096, 4096), 8 units
// per pixel: it covers x -4096..4096 and y 4096..-4096.
const PLACE: Placement = {
	height: 1024,
	posX: -4096,
	posY: 4096,
	rotate: false,
	scale: 8,
	width: 1024,
};

describe("worldToPicture", () => {
	test("corners and centre", () => {
		expect(worldToPicture(-4096, 4096, PLACE)).toEqual({ u: 0, v: 0 });
		expect(worldToPicture(4096, -4096, PLACE)).toEqual({ u: 1, v: 1 });
		expect(worldToPicture(0, 0, PLACE)).toEqual({ u: 0.5, v: 0.5 });
	});

	test("world y up is picture y down", () => {
		const north = worldToPicture(0, 2048, PLACE);
		const south = worldToPicture(0, -2048, PLACE);
		expect(north?.v).toBe(0.25);
		expect(south?.v).toBe(0.75);
	});

	test("points off the picture are dropped", () => {
		expect(worldToPicture(5000, 0, PLACE)).toBeNull();
		expect(worldToPicture(0, 4097, PLACE)).toBeNull();
	});

	test("an unusable placement gives null", () => {
		expect(worldToPicture(0, 0, { ...PLACE, scale: 0 })).toBeNull();
		expect(worldToPicture(0, 0, { ...PLACE, width: 0 })).toBeNull();
		expect(worldToPicture(Number.NaN, 0, PLACE)).toBeNull();
	});

	test("rotate turns a quarter turn", () => {
		const rotated = { ...PLACE, rotate: true };
		// top-left of the unrotated picture lands bottom-left
		expect(worldToPicture(-4096, 4096, rotated)).toEqual({ u: 0, v: 1 });
		// the centre stays put
		expect(worldToPicture(0, 0, rotated)).toEqual({ u: 0.5, v: 0.5 });
	});
});

describe("binPoints", () => {
	test("counts points per cell, stable order", () => {
		const cells = binPoints(
			[
				{ u: 0.9, v: 0.9 },
				{ u: 0.1, v: 0.1 },
				{ u: 0.12, v: 0.14 },
			],
			4
		);
		expect(cells).toEqual([
			{ col: 0, n: 2, row: 0 },
			{ col: 3, n: 1, row: 3 },
		]);
	});

	test("the far edge (u or v of 1) stays in the last cell", () => {
		expect(binPoints([{ u: 1, v: 1 }], 4)).toEqual([{ col: 3, n: 1, row: 3 }]);
	});

	test("no points, no cells", () => {
		expect(binPoints([], 8)).toEqual([]);
	});
});

describe("cellStrength", () => {
	test("from a floor to full", () => {
		expect(cellStrength(0, 10)).toBe(0);
		expect(cellStrength(10, 10)).toBe(1);
		expect(cellStrength(1, 100)).toBeCloseTo(0.18 + 0.82 * 0.1);
		expect(cellStrength(5, 0)).toBe(0);
	});
});

describe("buildHeatLayers", () => {
	const red = (x: number, y: number): MapHeatPoint => [x, y, 2];
	const blu = (x: number, y: number): MapHeatPoint => [x, y, 3];

	test("splits teams and shares one max per layer", () => {
		const out = buildHeatLayers(
			{
				captures: [],
				deaths: [blu(0, 0)],
				kills: [red(0, 0), red(1, -1), blu(-4000, 4000), red(9999, 0)],
				sampleOf: 40,
			},
			PLACE,
			8
		);
		expect(out.size).toBe(8);
		expect(out.sampleOf).toBe(40);
		// the point off the picture is not counted
		expect(out.layers.kills.count).toEqual({ blu: 1, red: 2 });
		expect(out.layers.kills.max).toBe(2);
		expect(out.layers.kills.red).toEqual([{ col: 4, n: 2, row: 4 }]);
		expect(out.layers.deaths.count).toEqual({ blu: 1, red: 0 });
		expect(layerIsEmpty(out.layers.captures)).toBe(true);
		expect(layerIsEmpty(out.layers.kills)).toBe(false);
	});
});
