import { describe, expect, test } from "bun:test";

import type { Vec3 } from "../src/camera";
import { footBones, movingSpot, trackFeet } from "../src/feet";
import { floorSpot } from "../src/merc-frame";

const THREE = await import("three");

const FEET: Vec3[] = [
	[-0.2, 0.05, 0.1],
	[0.2, 0.05, -0.1],
];
const STANDING: Vec3 = [0, 1, 0];

describe("movingSpot", () => {
	test("a standing merc has the still stage's shadow, all of it", () => {
		const spot = movingSpot({
			feet: FEET,
			height: 2,
			hips: STANDING,
			rest: 0.05,
		});
		expect(spot).toMatchObject(floorSpot(FEET, 2) ?? { x: "no spot" });
		expect(spot?.strength).toBe(1);
	});

	test("it fades as both feet leave the floor, and is gone high up", () => {
		const strengthAt = (lift: number) =>
			movingSpot({
				feet: FEET.map(([x, y, z]): Vec3 => [x, y + lift, z]),
				height: 2,
				hips: [0, 1 + lift, 0],
				rest: 0.05,
			})?.strength;
		expect(strengthAt(0.5)).toBeCloseTo(0.5, 9);
		expect(strengthAt(1.4)).toBe(0);
	});

	test("one foot on the floor keeps all of it", () => {
		const spot = movingSpot({
			feet: [
				[-0.2, 0.05, 0],
				[0.2, 0.9, 0.3],
			],
			height: 2,
			hips: STANDING,
			rest: 0.05,
		});
		expect(spot?.strength).toBe(1);
	});

	test("lying down with his feet up, it reaches under his hips", () => {
		const spot = movingSpot({
			feet: [
				[-0.2, 1.4, 1],
				[0.2, 1.4, 1],
			],
			height: 2,
			hips: [0, 0.2, 0],
			rest: 0.05,
		});
		expect(spot?.strength).toBe(1);
		expect(spot?.z).toBeCloseTo(0.5, 9);
		expect(spot?.deep).toBeGreaterThan(1);
	});

	test("null without foot bones", () => {
		expect(
			movingSpot({ feet: [], height: 2, hips: STANDING, rest: 0 })
		).toBeNull();
	});
});

/** A merc of three bones on a mark that is moved, turned and scaled. */
function rig() {
	const space = new THREE.Group();
	const root = new THREE.Group();
	const bone = (name: string, x: number, y: number) => {
		const made = new THREE.Bone();
		made.name = name;
		made.position.set(x, y, 0);
		root.add(made);
		return made;
	};
	bone("bip_pelvis", 0, 1);
	const left = bone("bip_foot_L", 0.2, 0.05);
	const right = bone("bip_foot_R", -0.2, 0.05);
	bone("bip_hand_L", 0.6, 1);
	space.add(root);
	space.position.set(5, 2, -3);
	space.rotation.y = 1.2;
	space.scale.setScalar(0.5);
	return { left, right, root, space };
}

describe("trackFeet", () => {
	test("reads the feet as posed now, in his own space", () => {
		const { left, right, root, space } = rig();
		expect(footBones(root)).toHaveLength(2);
		const spot = trackFeet(THREE, { height: 2, root, space });
		expect(spot()?.x).toBeCloseTo(0, 9);
		expect(spot()?.strength).toBeCloseTo(1, 9);
		left.position.set(0.7, 0.55, 0);
		right.position.set(0.3, 0.55, 0);
		expect(spot()?.x).toBeCloseTo(0.5, 9);
		expect(spot()?.strength).toBeCloseTo(0.5, 9);
	});
});
