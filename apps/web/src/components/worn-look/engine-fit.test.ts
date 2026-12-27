import { describe, expect, test } from "bun:test";

import {
	BufferAttribute,
	BufferGeometry,
	Group,
	Mesh,
	PerspectiveCamera,
	Vector3,
} from "three";

import {
	aimSweep,
	fitDistance,
	measureSweep,
	type Sweep,
	withEffects,
	withFeetEffect,
} from "./engine-fit";
import { FEET } from "./look";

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

/** A box this wide and this high, standing on the floor. */
function box(width: number, height: number): Group {
	const w = width / 2;
	const corners = [0, height].flatMap((y) =>
		[-w, w].flatMap((x) => [-w, w].map((z) => [x, y, z]))
	);
	const geometry = new BufferGeometry();
	geometry.setAttribute(
		"position",
		new BufferAttribute(new Float32Array(corners.flat()), 3)
	);
	return new Group().add(new Mesh(geometry));
}

describe("a flat figure", () => {
	const still = () => undefined;

	test("is looked down on, and stays inside the picture all the way round", () => {
		const plate = box(1, 0.05);
		const sweep = measureSweep(plate, still, 0, 0);
		expect(sweep?.tilt).toBeGreaterThan(0.4);
		if (!sweep) {
			return;
		}
		for (const aspect of [0.5, 1, 2]) {
			const camera = new PerspectiveCamera(30, aspect, 0.05, 50);
			aimSweep(camera, plate, sweep);
			camera.updateMatrixWorld(true);
			expect(camera.position.y).toBeGreaterThan(0.5);
			for (let step = 0; step < 72; step += 1) {
				const yaw = (step * Math.PI) / 36;
				for (const { r, y } of sweep.points) {
					const at = new Vector3(
						r * Math.sin(yaw),
						y,
						r * Math.cos(yaw)
					).project(camera);
					expect(Math.max(Math.abs(at.x), Math.abs(at.y))).toBeLessThan(1);
				}
			}
		}
	});

	test("with an effect over it is still looked down on", () => {
		expect(measureSweep(box(1, 0.05), still, 0, 0.32)?.tilt).toBeGreaterThan(0);
	});

	test("any other figure is seen level", () => {
		expect(measureSweep(box(1, 0.5), still, 0, 0)?.tilt).toBeUndefined();
	});
});

describe("withFeetEffect", () => {
	test("makes room around and above the figure, and steps back for it", () => {
		const roomy = withFeetEffect(figure);
		expect(roomy.reach).toBe(1);
		expect(roomy.centerY).toBeCloseTo(1.15);
		expect(roomy.points).toEqual(expect.arrayContaining(figure.points));
		expect(fitDistance(roomy, 30, 1.6)).toBeGreaterThan(
			fitDistance(figure, 30, 1.6)
		);
	});

	test("never makes a wider or taller figure smaller", () => {
		const giant: Sweep = {
			centerY: 2,
			points: [
				{ r: 0.5, y: 0 },
				{ r: 1.8, y: 4 },
			],
			reach: 1.8,
		};
		expect(withFeetEffect(giant)).toMatchObject({ centerY: 2, reach: 1.8 });
	});
});

describe("withEffects", () => {
	const on = (...attachments: string[]) =>
		attachments.map((attachment) => ({ attachment, base: "/fx/", id: 99 }));

	test("an effect on the head gets room above it", () => {
		const roomy = withEffects(figure, on("head"));
		expect(roomy.centerY).toBeCloseTo(1.16);
		expect(roomy.reach).toBe(figure.reach);
		const highest = Math.max(...roomy.points.map((p) => p.y));
		expect(highest).toBeCloseTo(2.32);
		expect(fitDistance(roomy, 30, 1.6)).toBeGreaterThan(
			fitDistance(figure, 30, 1.6)
		);
	});

	test("a tall one gets the room it stands in", () => {
		// Stormy Storm: its cloud is 47 game units above the head.
		const roomy = withEffects(figure, [
			...on("head"),
			{ attachment: "head", base: "/fx/", id: 29 },
		]);
		const highest = Math.max(...roomy.points.map((p) => p.y));
		expect(highest).toBeGreaterThan(2 + 47 * 0.0254);
		expect(roomy.centerY).toBeCloseTo(highest / 2);
	});

	test("effects on a foot, a hand or the back keep the framing", () => {
		expect(withEffects(figure, on("foot_L", "weapon_bone", "flag"))).toBe(
			figure
		);
		expect(withEffects(figure)).toBe(figure);
	});

	test("an effect around the player gets the room of a respawn effect", () => {
		expect(withEffects(figure, on(FEET))).toEqual(withFeetEffect(figure));
	});
});
