import { describe, expect, test } from "bun:test";

import {
	lensZoom,
	MAX_LENS,
	MIN_LENS,
	type Shot,
	type Vec3,
} from "../src/camera";
import { MAX_DISTANCE, MIN_DISTANCE, moveShot, POLE } from "../src/camera-move";

const shot: Shot = { fov: 30, position: [0, 1.5, 4], target: [0, 1, 0] };

const distance = (s: Shot) =>
	Math.hypot(
		s.position[0] - s.target[0],
		s.position[1] - s.target[1],
		s.position[2] - s.target[2]
	);
const offset = (s: Shot): Vec3 => [
	s.position[0] - s.target[0],
	s.position[1] - s.target[1],
	s.position[2] - s.target[2],
];

function expectClose(actual: readonly number[], expected: readonly number[]) {
	expect(actual).toHaveLength(expected.length);
	actual.forEach((value, index) => {
		expect(value).toBeCloseTo(expected[index] ?? Number.NaN, 6);
	});
}

describe("moveShot", () => {
	test("no move leaves the shot where it is", () => {
		const moved = moveShot(shot, {});
		expectClose(moved.position, shot.position);
		expectClose(moved.target, shot.target);
		expect(moved.fov).toBe(shot.fov);
	});

	test("height lifts the camera and its look point together", () => {
		const raised = moveShot(shot, { height: 0.15 });
		expectClose(raised.position, [0, 1.65, 4]);
		expectClose(raised.target, [0, 1.15, 0]);
		const lowered = moveShot(raised, { height: -0.15 });
		expectClose(lowered.position, shot.position);
	});

	test("a lens changes the field of view and keeps him as big", () => {
		for (const lens of [15, 52]) {
			const moved = moveShot(shot, { lens });
			expect(moved.fov).toBe(lens);
			expectClose(moved.target, shot.target);
			// His size in the picture: the frame's height at his distance.
			const frame = (s: Shot) =>
				distance(s) * Math.tan((s.fov * Math.PI) / 360);
			expect(frame(moved)).toBeCloseTo(frame(shot), 6);
			expect(distance(moved)).toBeCloseTo(
				distance(shot) / lensZoom(shot.fov, lens),
				6
			);
		}
	});

	test("a lens past the ends is held at them", () => {
		expect(moveShot(shot, { lens: 1 }).fov).toBe(MIN_LENS);
		expect(moveShot(shot, { lens: 170 }).fov).toBe(MAX_LENS);
	});

	test("Wide, then back to the lens it had, comes back to the same shot", () => {
		const back = moveShot(moveShot(shot, { lens: 52 }), { lens: 30 });
		expectClose(back.position, shot.position);
		expect(back.fov).toBe(30);
	});

	test("zoom steps in along the same line, within the distance limits", () => {
		const closer = moveShot(shot, { zoom: 2 });
		expect(distance(closer)).toBeCloseTo(distance(shot) / 2, 6);
		const way = offset(shot);
		const near = offset(closer);
		expectClose(
			near.map((n) => n * 2),
			way
		);
		expect(distance(moveShot(shot, { zoom: 1000 }))).toBeCloseTo(
			MIN_DISTANCE,
			6
		);
		expect(distance(moveShot(shot, { zoom: 0.0001 }))).toBeCloseTo(
			MAX_DISTANCE,
			6
		);
	});

	test("orbit swings round the look point at the same distance", () => {
		const swung = moveShot(shot, { orbit: [Math.PI / 2, 0] });
		expectClose(swung.target, shot.target);
		expect(distance(swung)).toBeCloseTo(distance(shot), 6);
		// A quarter turn from in front (+z) is to his side (+x).
		expect(swung.position[0]).toBeGreaterThan(3.9);
		expect(swung.position[1]).toBeCloseTo(shot.position[1], 6);
	});

	test("orbit up stops short of straight overhead", () => {
		const over = moveShot(shot, { orbit: [0, Math.PI] });
		const [x = 0, y = 0, z = 0] = offset(over);
		expect(Math.acos(y / Math.hypot(x, y, z))).toBeCloseTo(POLE, 6);
	});

	test("lookAt moves the look point; the camera keeps its side", () => {
		const centred = moveShot(shot, { lookAt: [1, 1, 1] });
		expectClose(centred.target, [1, 1, 1]);
		expectClose(offset(centred), offset(shot));
	});

	test("pan slides across the picture by shares of its height", () => {
		const level: Shot = { fov: 30, position: [0, 1, 4], target: [0, 1, 0] };
		const tall = 2 * 4 * Math.tan((30 * Math.PI) / 360);
		const slid = moveShot(level, { pan: [0.5, 0.25] });
		expectClose(slid.target, [0.5 * tall, 1 + 0.25 * tall, 0]);
		expectClose(offset(slid), offset(level));
	});
});
