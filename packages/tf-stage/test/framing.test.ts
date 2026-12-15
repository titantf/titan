import { describe, expect, test } from "bun:test";

import {
	CAMERA_PRESETS,
	type Focus,
	presetShot,
	resolvePath,
	type Shot,
	type Vec3,
	zoomed,
} from "../src/camera";
import { FRAME_SAFE, keepInFrame, reframes, shotAxes } from "../src/framing";

const DEG = Math.PI / 180;
const ASPECTS = [16 / 9, 390 / 700, 1];
const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3];

/** The one thing a list must hold, or the test fails here. */
function one<T>(list: readonly T[], at = 0): T {
	const found = list[at];
	if (found === undefined) {
		throw new Error(`nothing at ${at}`);
	}
	return found;
}

/** Where a point lands in the picture: -1 to 1 across and up. */
function onScreen(shot: Shot, point: Vec3, aspect: number): [number, number] {
	const { forward, right, up } = shotAxes(shot);
	const away: Vec3 = [
		point[0] - shot.position[0],
		point[1] - shot.position[1],
		point[2] - shot.position[2],
	];
	const along = (axis: Vec3) =>
		away[0] * axis[0] + away[1] * axis[1] + away[2] * axis[2];
	const tall = Math.tan((shot.fov * DEG) / 2) * along(forward);
	return [along(right) / (tall * aspect), along(up) / tall];
}

/** A tall merc with his crown and chin, his head leaning out as he plays. */
function headPoints(height: number, lean = 0): Vec3[] {
	return [
		[lean, height, 0],
		[lean, height * 0.8, 0],
	];
}

describe("shotAxes", () => {
	test("is right-handed, the world's up kept up", () => {
		const { forward, right, up } = shotAxes({
			fov: 30,
			position: [0, 1, 5],
			target: [0, 1, 0],
		});
		expect(forward[2]).toBeCloseTo(-1);
		expect(right[0]).toBeCloseTo(1);
		expect(up[1]).toBeCloseTo(1);
	});

	test("straight down still gives a right", () => {
		const { right } = shotAxes({
			fov: 30,
			position: [0, 5, 0],
			target: [0, 0, 0],
		});
		expect(Math.hypot(...right)).toBeCloseTo(1);
	});
});

describe("keepInFrame", () => {
	const shot: Shot = { fov: 30, position: [0, 1, 3], target: [0, 1, 0] };

	test("a shot that already shows the points does not move", () => {
		expect(keepInFrame(shot, [[0, 1.1, 0]], 16 / 9)).toBe(shot);
		expect(keepInFrame(shot, [], 16 / 9)).toBe(shot);
	});

	test("a head over the top edge brings the shot up to it, no further", () => {
		const head: Vec3 = [0, 2.2, 0];
		const kept = keepInFrame(shot, [head], 16 / 9);
		expect(kept.position[1]).toBeGreaterThan(shot.position[1]);
		expect(kept.target[1] - kept.position[1]).toBeCloseTo(0);
		expect(onScreen(kept, head, 16 / 9)[1]).toBeCloseTo(FRAME_SAFE);
	});

	test("keeps the distance and lens: a close-up stays one", () => {
		const kept = keepInFrame(shot, [[0.9, 2.2, 0]], 16 / 9);
		const distance = (s: Shot) =>
			Math.hypot(
				s.target[0] - s.position[0],
				s.target[1] - s.position[1],
				s.target[2] - s.position[2]
			);
		expect(distance(kept)).toBeCloseTo(distance(shot));
		expect(kept.fov).toBe(shot.fov);
	});

	test("a head out to the side slides the shot across", () => {
		const head: Vec3 = [2, 1, 0];
		const kept = keepInFrame(shot, [head], 9 / 16);
		expect(kept.position[0]).toBeGreaterThan(0);
		expect(onScreen(kept, head, 9 / 16)[0]).toBeCloseTo(FRAME_SAFE);
	});

	test("too tall for the frame, the top of the head wins", () => {
		const crown: Vec3 = [0, 3, 0];
		const kept = keepInFrame(shot, [crown, [0, -2, 0]], 16 / 9);
		expect(onScreen(kept, crown, 16 / 9)[1]).toBeCloseTo(FRAME_SAFE);
	});

	test("points behind the camera are left out", () => {
		expect(keepInFrame(shot, [[0, 9, 6]], 16 / 9)).toBe(shot);
	});
});

describe("resolvePath keeps the head in", () => {
	for (const height of [1.6, 1.9, 2.1]) {
		test(`every preset, zoom and frame, a merc ${height} m tall`, () => {
			const focus: Focus = {
				center: [0, 0, 0],
				head: headPoints(height, 0.25),
				height,
				width: 0.8,
			};
			for (const preset of CAMERA_PRESETS) {
				for (const zoom of ZOOMS) {
					for (const aspect of ASPECTS) {
						const shot = one(
							resolvePath(
								[{ ease: "linear", preset, t: 0, zoom }],
								() => focus,
								aspect
							)
						);
						for (const point of focus.head ?? []) {
							const [x, y] = onScreen(shot, point, aspect);
							expect(Math.abs(x)).toBeLessThanOrEqual(FRAME_SAFE + 1e-6);
							expect(y).toBeLessThanOrEqual(FRAME_SAFE + 1e-6);
						}
					}
				}
			}
		});
	}

	test("without head points the zoom is the plain zoom", () => {
		const focus: Focus = { center: [0, 0, 0], height: 1.9, width: 0.8 };
		const shot = one(
			resolvePath(
				[{ ease: "linear", preset: "front", t: 0, zoom: 2 }],
				() => focus,
				16 / 9
			)
		);
		const plain = zoomed(presetShot("front", focus, 16 / 9), 2);
		expect(shot.position).toEqual(plain.position);
	});

	test("a hand camera at zoom 1 stays where it was put", () => {
		const focus: Focus = {
			center: [0, 0, 0],
			head: headPoints(1.9),
			height: 1.9,
			width: 0.8,
		};
		const shot = one(
			resolvePath(
				[
					{
						ease: "linear",
						fov: 30,
						position: [0, 0.3, 1],
						t: 0,
						target: [0, 0.3, 0],
					},
				],
				() => focus,
				16 / 9
			)
		);
		expect(shot.position).toEqual([0, 0.3, 1]);
	});
});

describe("reframes", () => {
	test("zoom, lens and a swing frame anew; a slide or a lift do not", () => {
		expect(reframes({ zoom: 1.25 })).toBe(true);
		expect(reframes({ lens: 20 })).toBe(true);
		expect(reframes({ orbit: [0.3, 0] })).toBe(true);
		expect(reframes({ zoom: 1 })).toBe(false);
		expect(reframes({})).toBe(false);
	});
});
