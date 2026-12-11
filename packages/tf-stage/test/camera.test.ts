import { describe, expect, test } from "bun:test";
import type { CameraKey, Focus } from "../src/camera";
import {
	CAMERA_PRESETS,
	clearShot,
	presetShot,
	resolvePath,
	shotAt,
	zoomed,
} from "../src/camera";

const focus: Focus = { center: [0, 0, 0], height: 2, width: 3 };

function key(
	t: number,
	x: number,
	ease: CameraKey["ease"] = "smooth"
): CameraKey {
	return { ease, fov: 30, position: [x, 1, 5], t, target: [0, 1, 0] };
}

describe("presetShot", () => {
	test("every preset looks at the cast from in front of it", () => {
		for (const preset of CAMERA_PRESETS) {
			const shot = presetShot(preset, focus, 16 / 9);
			const [x, , z] = shot.position;
			expect(Math.hypot(x, z)).toBeGreaterThan(1);
			expect(shot.target[1]).toBeGreaterThan(0);
			expect(shot.target[1]).toBeLessThan(focus.height * 1.01);
		}
	});

	test("a wide cast pushes the camera back in a narrow frame", () => {
		const wideCast = { ...focus, width: 8 };
		const near = presetShot("front", wideCast, 16 / 9);
		const far = presetShot("front", wideCast, 9 / 16);
		expect(far.position[2]).toBeGreaterThan(near.position[2]);
	});

	test("a close-up is nearer than a wide shot", () => {
		const close = presetShot("close-up", focus, 1);
		const wide = presetShot("wide", focus, 1);
		expect(Math.hypot(...close.position)).toBeLessThan(
			Math.hypot(...wide.position)
		);
	});

	test("the low hero shot looks up, the high shot looks down", () => {
		const low = presetShot("low-hero", focus, 1);
		const high = presetShot("high", focus, 1);
		expect(low.position[1]).toBeLessThan(low.target[1]);
		expect(high.position[1]).toBeGreaterThan(high.target[1]);
	});
});

describe("shotAt", () => {
	const keys = [key(0, -2), key(2, 0), key(4, 2)];

	test("holds the first shot before it and the last after it", () => {
		expect(shotAt(keys, -1).position[0]).toBe(-2);
		expect(shotAt(keys, 9).position[0]).toBe(2);
	});

	test("passes through every key at its time", () => {
		expect(shotAt(keys, 2).position[0]).toBeCloseTo(0);
	});

	test("moves smoothly and one way between keys", () => {
		let last = Number.NEGATIVE_INFINITY;
		for (let t = 0; t <= 4; t += 0.1) {
			const [x] = shotAt(keys, t).position;
			expect(x).toBeGreaterThanOrEqual(last - 1e-9);
			last = x;
		}
	});

	test("eases out of a smooth key and passes linear ones at speed", () => {
		const smooth = [key(0, 0), key(1, 1)];
		const linear = [key(0, 0, "linear"), key(1, 1, "linear")];
		expect(shotAt(smooth, 0.1).position[0]).toBeLessThan(0.1);
		expect(shotAt(linear, 0.1).position[0]).toBeCloseTo(0.1);
	});

	test("blends the field of view", () => {
		const zoom = [
			{ ...key(0, 0), fov: 20 },
			{ ...key(1, 0), fov: 40 },
		];
		expect(shotAt(zoom, 0.5).fov).toBeCloseTo(30);
	});

	test("needs a key", () => {
		expect(() => shotAt([], 0)).toThrow();
	});
});

describe("resolvePath", () => {
	const soloFocus: Focus = { center: [2, 0, 0], height: 1.8, width: 1.2 };
	const focusFor = (subject?: string) =>
		subject === "heavy" ? soloFocus : focus;

	test("frames presets and keeps keys placed by hand", () => {
		const keys = resolvePath(
			[
				{ ease: "smooth", preset: "wide", t: 0 },
				{
					ease: "linear",
					fov: 18,
					position: [1, 2, 3],
					t: 3,
					target: [0, 1, 0],
				},
			],
			focusFor,
			16 / 9
		);
		expect(keys[0]).toEqual({
			...presetShot("wide", focus, 16 / 9),
			ease: "smooth",
			t: 0,
		});
		expect(keys[1]).toEqual({
			ease: "linear",
			fov: 18,
			position: [1, 2, 3],
			t: 3,
			target: [0, 1, 0],
		});
	});

	test("a preset with a subject frames that merc alone", () => {
		const [solo] = resolvePath(
			[{ ease: "smooth", preset: "close-up", subject: "heavy", t: 0 }],
			focusFor,
			1
		);
		expect(solo?.target[0]).toBe(2);
		expect(solo).toMatchObject(presetShot("close-up", soloFocus, 1));
	});
});

describe("zoom", () => {
	const shot = {
		fov: 30,
		position: [0, 1, 8] as const,
		target: [0, 1, 0] as const,
	};

	test("twice the zoom is half the way to what the shot looks at", () => {
		expect(zoomed(shot, 2).position).toEqual([0, 1, 4]);
		expect(zoomed(shot, 0.5).position).toEqual([0, 1, 16]);
		expect(zoomed(shot, 2).target).toEqual([0, 1, 0]);
		expect(zoomed(shot, 1)).toBe(shot);
	});

	test("a key's zoom brings a preset closer, still framed on the cast", () => {
		const at = () => focus;
		const [plain] = resolvePath(
			[{ ease: "smooth", preset: "front", t: 0 }],
			at,
			1
		);
		const [close] = resolvePath(
			[{ ease: "smooth", preset: "front", t: 0, zoom: 2 }],
			at,
			1
		);
		if (!(plain && close)) {
			throw new Error("both keys resolve");
		}
		expect(close.target).toEqual(plain.target);
		expect(close.position[2]).toBeCloseTo(plain.position[2] / 2, 6);
		expect(close.fov).toBe(plain.fov);
	});
});

describe("clearShot", () => {
	const shot = {
		fov: 30,
		position: [0, 1, 10] as const,
		target: [0, 1, 0] as const,
	};

	test("a clear way leaves the shot alone", () => {
		expect(clearShot(shot, () => null)).toBe(shot);
	});

	test("a wall pulls the camera in front of it and opens the lens", () => {
		const cleared = clearShot(shot, () => 4);
		expect(cleared.position[2]).toBeCloseTo(3.8);
		expect(cleared.target).toEqual(shot.target);
		// Twice as close needs a lens about twice as wide to frame alike.
		expect(cleared.fov).toBeGreaterThan(60);
		expect(cleared.fov).toBeLessThanOrEqual(80);
	});

	test("a wall right at the subject still keeps the camera off him", () => {
		const cleared = clearShot(shot, () => 0.1);
		expect(cleared.position[2]).toBeCloseTo(0.6);
	});

	test("the wall is looked for from the subject out to the camera", () => {
		const asked: unknown[] = [];
		clearShot(shot, (from, to) => {
			asked.push(from, to);
			return null;
		});
		expect(asked).toEqual([shot.target, shot.position]);
	});
});
