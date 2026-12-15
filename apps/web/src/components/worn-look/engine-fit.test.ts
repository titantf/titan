import { describe, expect, test } from "bun:test";

import { fitDistance, type Sweep } from "./engine-fit";

/** Where a point lands on screen (-1 to 1 each way) at one turn angle. */
function project(
	point: { r: number; y: number },
	yaw: number,
	sweep: Sweep,
	distance: number,
	fov: number,
	aspect: number
) {
	const tanV = Math.tan(((fov / 2) * Math.PI) / 180);
	const x = point.r * Math.sin(yaw);
	const depth = distance - point.r * Math.cos(yaw);
	return {
		x: x / depth / (tanV * aspect),
		y: (point.y - sweep.centerY) / depth / tanV,
	};
}

// A Heavy-like figure: 2 tall, a Minigun reaching 0.9 out at waist height.
const figure: Sweep = {
	centerY: 1,
	points: [
		{ r: 0.15, y: 0 },
		{ r: 0.35, y: 0.95 },
		{ r: 0.9, y: 1.05 },
		{ r: 0.45, y: 1.5 },
		{ r: 0.12, y: 2 },
	],
	reach: 0.9,
};

describe("fitDistance", () => {
	for (const aspect of [0.6, 0.75, 1, 1.6, 2.4]) {
		test(`every point stays inside at every angle (aspect ${aspect})`, () => {
			const distance = fitDistance(figure, 30, aspect);
			let widest = 0;
			for (let step = 0; step < 360; step += 1) {
				const yaw = (step * Math.PI) / 180;
				for (const point of figure.points) {
					const at = project(point, yaw, figure, distance, 30, aspect);
					widest = Math.max(widest, Math.abs(at.x), Math.abs(at.y));
				}
			}
			// Inside, with the 10% room, and not needlessly far back.
			expect(widest).toBeLessThanOrEqual(1 / 1.1 + 1e-6);
			expect(widest).toBeGreaterThan(0.85);
		});
	}

	test("a narrow box steps back further than a wide one", () => {
		expect(fitDistance(figure, 30, 0.6)).toBeGreaterThan(
			fitDistance(figure, 30, 2.4)
		);
	});
});
