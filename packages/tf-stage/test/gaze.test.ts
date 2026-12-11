import { describe, expect, test } from "bun:test";
import type { GazeFrame } from "../src/gaze";
import {
	aimAt,
	aimDirection,
	aimOf,
	GAZE_PITCH,
	GAZE_YAW,
	headAim,
	lookWeight,
	withinReach,
	yawBetween,
} from "../src/gaze";

/** A merc at the origin, eyes at 1.7 m, facing the front, head straight. */
const frame: GazeFrame = {
	chestYaw: 0,
	eyes: [0, 1.7, 0],
	head: { pitch: 0, yaw: 0 },
};
const sight = { camera: [0, 1.7, 5] as const, eyesOf: () => null };

describe("aims", () => {
	test("0 looks along +z, positive yaw towards +x, positive pitch up", () => {
		expect(aimOf([0, 0, 1])).toEqual({ pitch: 0, yaw: 0 });
		expect(aimOf([1, 0, 0]).yaw).toBeCloseTo(Math.PI / 2, 6);
		expect(aimOf([0, 1, 1]).pitch).toBeCloseTo(Math.PI / 4, 6);
		expect(aimAt([0, 1, 0], [0, 0, 1]).pitch).toBeCloseTo(-Math.PI / 4, 6);
	});

	test("a direction and its aim go both ways", () => {
		const aim = { pitch: 0.3, yaw: -1.1 };
		const back = aimOf(aimDirection(aim));
		expect(back.pitch).toBeCloseTo(aim.pitch, 6);
		expect(back.yaw).toBeCloseTo(aim.yaw, 6);
	});

	test("a point on the eyes is no direction: level, to the front", () => {
		expect(aimAt([1, 2, 3], [1, 2, 3])).toEqual({ pitch: 0, yaw: 0 });
	});

	test("the shortest turn goes the short way round", () => {
		expect(yawBetween(3, -3)).toBeCloseTo(2 * Math.PI - 6, 6);
		expect(yawBetween(-3, 3)).toBeCloseTo(6 - 2 * Math.PI, 6);
		expect(yawBetween(0.2, 0.5)).toBeCloseTo(0.3, 6);
	});
});

describe("withinReach", () => {
	test("a neck only goes so far to a side, up and down", () => {
		const far = withinReach({ pitch: 1.4, yaw: 2 }, 0);
		expect(far).toEqual({ pitch: GAZE_PITCH, yaw: GAZE_YAW });
		const low = withinReach({ pitch: -1.4, yaw: -2 }, 0);
		expect(low).toEqual({ pitch: -GAZE_PITCH, yaw: -GAZE_YAW });
	});

	test("the limit turns with his chest", () => {
		// Chest to his left by 90 degrees: straight ahead of the stage is
		// now as far right as his neck goes.
		const aim = withinReach({ pitch: 0, yaw: -0.5 }, Math.PI / 2);
		expect(aim.yaw).toBeCloseTo(Math.PI / 2 - GAZE_YAW, 6);
	});

	test("an aim within reach stays as it is", () => {
		const aim = withinReach({ pitch: 0.2, yaw: 0.4 }, 0);
		expect(aim.pitch).toBeCloseTo(0.2, 9);
		expect(aim.yaw).toBeCloseTo(0.4, 9);
	});
});

describe("headAim", () => {
	test("into the camera: straight at it when it is in front", () => {
		const turn = headAim({ at: "camera" }, frame, sight);
		expect(turn?.weight).toBe(1);
		expect(turn?.aim.yaw).toBeCloseTo(0, 6);
		expect(turn?.aim.pitch).toBeCloseTo(0, 6);
	});

	test("a camera up to his left: he looks up and left at it", () => {
		const turn = headAim({ at: "camera" }, frame, {
			...sight,
			camera: [3, 3.7, 3],
		});
		expect(turn?.aim.yaw).toBeCloseTo(Math.PI / 4, 6);
		expect(turn?.aim.pitch).toBeCloseTo(Math.atan2(2, Math.hypot(3, 3)), 6);
	});

	test("a camera behind him is let go of, not snapped to", () => {
		const behind = headAim({ at: "camera" }, frame, {
			...sight,
			camera: [0.1, 1.7, -5],
		});
		expect(behind?.weight).toBe(0);
		const beside = headAim({ at: "camera" }, frame, {
			...sight,
			camera: [5, 1.7, 0],
		});
		expect(beside?.weight).toBe(1);
		// Further round than his neck goes, he looks as far as he can.
		expect(beside?.aim.yaw).toBeCloseTo(GAZE_YAW, 6);
	});

	test("looking for a thing fades out evenly as it goes behind", () => {
		expect(lookWeight(0)).toBe(1);
		expect(lookWeight(2)).toBe(1);
		const half = lookWeight(2.55);
		expect(half).toBeGreaterThan(0.4);
		expect(half).toBeLessThan(0.6);
		expect(lookWeight(-3)).toBe(0);
		expect(lookWeight(2.5)).toBeGreaterThan(lookWeight(2.7));
	});

	test("at another merc: his eyes, or nothing when he is not on stage", () => {
		const eyesOf = (id: string) =>
			id === "scout" ? ([2, 1.5, 2] as const) : null;
		const turn = headAim({ at: "merc", id: "scout" }, frame, {
			...sight,
			eyesOf,
		});
		expect(turn?.aim.yaw).toBeCloseTo(Math.PI / 4, 6);
		expect(turn?.aim.pitch).toBeLessThan(0);
		expect(
			headAim({ at: "merc", id: "gone" }, frame, { ...sight, eyesOf })
		).toBeNull();
	});

	test("at a point of the stage", () => {
		const turn = headAim({ at: "point", point: [-1, 1.7, 1] }, frame, sight);
		expect(turn?.aim.yaw).toBeCloseTo(-Math.PI / 4, 6);
	});

	test("by hand: so far from where his clip has his head", () => {
		const nodding: GazeFrame = { ...frame, head: { pitch: -0.2, yaw: 0.3 } };
		const turn = headAim({ at: "turn", pitch: 0.1, yaw: 0.4 }, nodding, sight);
		expect(turn?.weight).toBe(1);
		expect(turn?.aim.yaw).toBeCloseTo(0.7, 6);
		expect(turn?.aim.pitch).toBeCloseTo(-0.1, 6);
		// Never further than his neck goes, whatever the clip adds.
		const far = headAim(
			{ at: "turn", pitch: 0, yaw: GAZE_YAW },
			nodding,
			sight
		);
		expect(far?.aim.yaw).toBeCloseTo(GAZE_YAW, 6);
	});
});
