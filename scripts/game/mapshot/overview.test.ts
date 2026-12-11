import { describe, expect, test } from "bun:test";

import {
	OVERVIEW_MARGIN_SHARE,
	OVERVIEW_MARGIN_UNITS,
	OVERVIEW_SKY_GAP,
	pixelToWorld,
	planOverview,
} from "./overview";
import type { PlayArea } from "./protocol";

const FRAME = { height: 1080, width: 1920 };

function area(over: Partial<PlayArea> = {}): PlayArea {
	return {
		play: { maxs: [3000, 1000, 500], mins: [-3000, -1000, -100] },
		samples: 30,
		sky: 1500,
		skyFound: true,
		world: { maxs: [16_384, 16_384, 4000], mins: [-16_384, -16_384, -4000] },
		...over,
	};
}

/** The engine's view size for cl_leveloverview (CViewRender::SetUpOverView, float32 maths). */
function engineView(levelOverview: number, frame = FRAME) {
	const sizeY = Math.trunc(Math.fround(1024 * Math.fround(levelOverview)));
	const aspect = Math.fround(frame.width / frame.height);
	const sizeX = Math.trunc(Math.fround(sizeY * aspect));
	return { sizeX, sizeY };
}

describe("overview plan", () => {
	test("covers the gameplay area with its margin, in a 2048 px square of 2 x 2 tiles", () => {
		const plan = planOverview(area(), FRAME);
		const side =
			6000 + 2 * (6000 * OVERVIEW_MARGIN_SHARE + OVERVIEW_MARGIN_UNITS);
		expect(plan.size).toBe(2048);
		expect(plan.scale * 2048).toBeGreaterThanOrEqual(side);
		expect(plan.scale * 8).toBe(Math.round(plan.scale * 8));
		expect(plan.tiles).toHaveLength(4);
		expect(plan.crop).toEqual({ size: 1024, x: 448, y: 28 });
		const [left, top] = pixelToWorld(plan, 0, 0);
		const [right, bottom] = pixelToWorld(plan, 2048, 2048);
		expect(left).toBeLessThanOrEqual(-3000 - 6000 * OVERVIEW_MARGIN_SHARE);
		expect(right).toBeGreaterThanOrEqual(3000 + 6000 * OVERVIEW_MARGIN_SHARE);
		expect(top).toBeGreaterThan(1000);
		expect(bottom).toBeLessThan(-1000);
	});

	test("the engine shows exactly the planned world size, with square pixels", () => {
		for (const width of [2000, 6000, 9000, 15_000]) {
			const plan = planOverview(
				area({
					play: { maxs: [width / 2, 500, 0], mins: [-width / 2, -500, 0] },
				}),
				FRAME
			);
			const { sizeX, sizeY } = engineView(plan.levelOverview);
			expect(sizeY).toBe(FRAME.height * plan.scale);
			expect(sizeX).toBe(FRAME.width * plan.scale);
		}
	});

	test("tiles are centred on their quarter, in whole units, and meet without a gap", () => {
		const plan = planOverview(area(), FRAME);
		const tileSpan = 1024 * plan.scale;
		for (const tile of plan.tiles) {
			const [x, y] = pixelToWorld(plan, tile.at.x + 512, tile.at.y + 512);
			expect(tile.eye[0]).toBe(x);
			expect(tile.eye[1]).toBe(y);
			expect(Number.isInteger(tile.eye[0])).toBe(true);
			expect(Number.isInteger(tile.eye[1])).toBe(true);
			expect(tile.eye[2]).toBe(1500 - OVERVIEW_SKY_GAP);
		}
		const xs = [...new Set(plan.tiles.map((t) => t.eye[0]))].sort(
			(a, b) => a - b
		);
		expect((xs[1] ?? 0) - (xs[0] ?? 0)).toBe(tileSpan);
		// The crop of a frame centred on the eye is exactly the tile's square.
		const half = (FRAME.width / 2 - plan.crop.x) * plan.scale;
		expect(half).toBe(tileSpan / 2);
	});

	test("without gameplay entities it fits the world", () => {
		const plan = planOverview(
			area({
				samples: 0,
				world: { maxs: [2000, 2000, 1000], mins: [-2000, -2000, 0] },
			}),
			FRAME
		);
		expect(plan.scale * 2048).toBeGreaterThanOrEqual(4000);
		expect(plan.posX + (plan.scale * 2048) / 2).toBeCloseTo(0, 0);
	});

	test("the square stays inside the world when the play area is near its edge", () => {
		const plan = planOverview(
			area({
				play: { maxs: [15_000, 1000, 0], mins: [13_000, -1000, 0] },
				world: { maxs: [15_500, 16_000, 2000], mins: [-16_000, -16_000, 0] },
			}),
			FRAME
		);
		expect(plan.posX + plan.scale * 2048).toBeLessThanOrEqual(15_501);
	});

	test("rejects a window the 1/8 unit grid cannot use", () => {
		expect(() => planOverview(area(), { height: 1081, width: 1920 })).toThrow(
			"multiple of 8"
		);
	});
});
