import { describe, expect, test } from "bun:test";
import type { Object3D } from "three";

import { createPoser } from "../src/poser";

const THREE = await import("three");

/** A merc of two bones; the arm starts turned 0 degrees. */
function rig() {
	const root = new THREE.Object3D();
	const arm = new THREE.Bone();
	arm.name = "arm";
	const leg = new THREE.Bone();
	leg.name = "leg";
	root.add(arm, leg);
	return { arm, leg, root };
}

const AXIS = new THREE.Vector3(0, 0, 1);

/** A clip that turns one bone from 0 to `degrees` about z over a second. */
function turn(bone: string, degrees: number) {
	const end = new THREE.Quaternion().setFromAxisAngle(
		AXIS,
		THREE.MathUtils.degToRad(degrees)
	);
	return new THREE.AnimationClip(`${bone}-${degrees}`, 1, [
		new THREE.QuaternionKeyframeTrack(
			`${bone}.quaternion`,
			[0, 1],
			[0, 0, 0, 1, end.x, end.y, end.z, end.w]
		),
	]);
}

function degreesOf(bone: Object3D): number {
	return THREE.MathUtils.radToDeg(
		2 * Math.acos(Math.min(1, Math.abs(bone.quaternion.w)))
	);
}

describe("createPoser", () => {
	test("poses a clip at any second, back and forth (scrubbing)", () => {
		const { arm, root } = rig();
		const poser = createPoser(THREE, root);
		const clip = turn("arm", 90);
		poser.pose([{ clip, time: 1, weight: 1 }]);
		expect(degreesOf(arm)).toBeCloseTo(90, 3);
		poser.pose([{ clip, time: 0.5, weight: 1 }]);
		expect(degreesOf(arm)).toBeCloseTo(45, 3);
		poser.pose([{ clip, time: 1, weight: 1 }]);
		expect(degreesOf(arm)).toBeCloseTo(90, 3);
	});

	test("a weight under 1 blends the clip with the pose under it", () => {
		const { arm, root } = rig();
		const poser = createPoser(THREE, root);
		poser.pose([{ clip: turn("arm", 90), time: 1, weight: 0.5 }]);
		expect(degreesOf(arm)).toBeCloseTo(45, 3);
	});

	test("blends two clips by their weights", () => {
		const { arm, root } = rig();
		const poser = createPoser(THREE, root);
		poser.pose([
			{ clip: turn("arm", 90), time: 1, weight: 0.5 },
			{ clip: turn("arm", 30), time: 1, weight: 0.5 },
		]);
		expect(degreesOf(arm)).toBeCloseTo(60, 1);
	});

	test("a clip moves only its own bones", () => {
		const { leg, root } = rig();
		const poser = createPoser(THREE, root);
		poser.pose([{ clip: turn("arm", 90), time: 1, weight: 1 }]);
		expect(degreesOf(leg)).toBeCloseTo(0, 5);
	});

	test("taking every clip away gives the pose back", () => {
		const { arm, root } = rig();
		arm.quaternion.setFromAxisAngle(AXIS, THREE.MathUtils.degToRad(20));
		const poser = createPoser(THREE, root);
		poser.pose([{ clip: turn("arm", 90), time: 1, weight: 1 }]);
		poser.pose([]);
		expect(degreesOf(arm)).toBeCloseTo(20, 3);
		poser.dispose();
	});
});
