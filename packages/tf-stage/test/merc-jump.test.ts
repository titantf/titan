import { describe, expect, test } from "bun:test";

import type { ClipLibrary } from "../src/clips";
import {
	JUMP_AIR,
	JUMP_HEIGHT,
	jumpAt,
	levelSkeleton,
	loadJump,
	startJump,
} from "../src/merc-jump";

const THREE = await import("three");

const LAND = 0.7;

const clip = (name: string, seconds: number) =>
	new THREE.AnimationClip(name, seconds, [
		new THREE.QuaternionKeyframeTrack(
			"bip_hip_L.quaternion",
			[0, seconds],
			[0.6, 0, 0, 0.8, 0.6, 0, 0, 0.8]
		),
	]);

/** A library of one class with these clips. */
function library(names: string[]): ClipLibrary {
	return {
		clip: (_cls, name) =>
			Promise.resolve(
				names.includes(name)
					? {
							clip: clip(name, LAND),
							info: {
								category: "move",
								length: LAND,
								loop: false,
								name,
								title: name,
							},
						}
					: null
			),
		list: () => Promise.resolve([]),
	};
}

describe("a jump on the stage", () => {
	test("he goes up, comes down and lands on the floor", () => {
		expect(jumpAt(0, LAND).lift).toBe(0);
		expect(jumpAt(JUMP_AIR / 2, LAND).lift).toBeCloseTo(JUMP_HEIGHT);
		expect(jumpAt(JUMP_AIR, LAND).lift).toBe(0);
		expect(jumpAt(JUMP_AIR + 0.2, LAND)).toMatchObject({
			done: false,
			land: { weight: 1 },
			start: { weight: 0 },
		});
	});

	test("the landing eases back into the pose he stood in", () => {
		const nearly = jumpAt(JUMP_AIR + LAND - 0.01, LAND);
		expect(nearly.land.weight).toBeLessThan(0.1);
		expect(jumpAt(JUMP_AIR + LAND, LAND).done).toBe(true);
	});

	test("the clips are those of the weapon he holds", async () => {
		const all = library([
			"jump_start_primary",
			"jump_land_primary",
			"jump_start_melee",
			"jump_land_melee",
		]);
		expect((await loadJump(all, "scout", "primary"))?.start.name).toBe(
			"jump_start_primary"
		);
		// Empty hands: the idle clip, or a slot his class has no pose for.
		expect((await loadJump(all, "scout", "idle"))?.land.name).toBe(
			"jump_land_melee"
		);
		expect(await loadJump(library([]), "scout", "primary")).toBeNull();
	});

	test("he ends where and how he stood", () => {
		const root = new THREE.Group();
		root.position.y = 3;
		const hip = new THREE.Bone();
		hip.name = "bip_hip_L";
		root.add(hip);
		const jump = startJump(
			THREE,
			{ height: 80, root },
			{ land: clip("land", LAND), start: clip("start", 0.8) }
		);
		expect(jump.step(JUMP_AIR / 2)).toBeCloseTo(JUMP_HEIGHT);
		expect(root.position.y).toBeCloseTo(3 + JUMP_HEIGHT * 80);
		expect(hip.quaternion.x).toBeCloseTo(0.6);
		expect(jump.step(JUMP_AIR / 2 + LAND)).toBeNull();
		expect(root.position.y).toBe(3);
		expect(hip.quaternion.x).toBeCloseTo(0);
	});

	test("his own idle clip's turned skeleton is straightened in place", () => {
		const root = new THREE.Group();
		const top = new THREE.Bone();
		top.name = "source_root";
		top.quaternion.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
		const hips = new THREE.Bone();
		hips.position.set(0, 1, 42);
		root.add(top.add(hips));
		root.updateMatrixWorld(true);
		const stood = hips.matrixWorld.clone();
		const turnBack = levelSkeleton(root);
		root.updateMatrixWorld(true);
		expect(top.quaternion.w).toBe(1);
		for (const [i, value] of hips.matrixWorld.elements.entries()) {
			expect(value).toBeCloseTo(stood.elements[i] ?? Number.NaN);
		}
		turnBack();
		expect(top.quaternion.x).toBeCloseTo(-Math.SQRT1_2);
		expect(hips.position.z).toBe(42);
	});
});
