import { describe, expect, test } from "bun:test";
import type { Object3D, Vector3 } from "three";

import { aimDirection } from "../src/gaze";
import { createHeadTurn, measureGazeRig } from "../src/head-turn";

const THREE = await import("three");

/**
 * A merc's spine as the class models have it: a root scaled to inches, a
 * chest, a neck and a head whose own axes are turned round at rest (the
 * head bone of a TF2 model points its z backwards), all facing +z.
 */
function spine() {
	const root = new THREE.Group();
	const source = new THREE.Object3D();
	source.scale.setScalar(0.0254);
	const chest = new THREE.Bone();
	chest.name = "bip_spine_3";
	chest.position.set(0, 55, 0);
	chest.rotation.set(0.4, 0, Math.PI / 2);
	const neck = new THREE.Bone();
	neck.name = "bip_neck";
	neck.position.set(8, 0, 0);
	neck.rotation.set(0, 0.3, -Math.PI / 2);
	const head = new THREE.Bone();
	head.name = "bip_head";
	head.position.set(0, 4, 0);
	head.rotation.set(Math.PI - 0.7, -0.3, 0);
	root.add(source);
	source.add(chest);
	chest.add(neck);
	neck.add(head);
	return { chest, head, neck, root };
}

/** Where the head faces in stage space, by the axis measured at rest. */
function facing(head: Object3D, front: Vector3): Vector3 {
	head.updateWorldMatrix(true, false);
	return front
		.clone()
		.applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
}

function expectAlong(got: Vector3, want: readonly number[]) {
	expect(got.x).toBeCloseTo(want[0] ?? 0, 4);
	expect(got.y).toBeCloseTo(want[1] ?? 0, 4);
	expect(got.z).toBeCloseTo(want[2] ?? 0, 4);
}

function rigged() {
	const bones = spine();
	const rig = measureGazeRig(THREE, bones.root);
	if (!rig) {
		throw new Error("the spine has a head");
	}
	return { ...bones, rig, turn: createHeadTurn(THREE, rig) };
}

describe("measureGazeRig", () => {
	test("finds which way each bone's own axes face at rest", () => {
		const { head, rig } = rigged();
		// At rest the head faces the model's front, whatever its own axes.
		expectAlong(facing(head, rig.headFront), [0, 0, 1]);
		expect(rig.neck?.name).toBe("bip_neck");
		expect(rig.chest.name).toBe("bip_spine_3");
	});

	test("a model without a head has no rig", () => {
		expect(measureGazeRig(THREE, new THREE.Group())).toBeNull();
	});
});

describe("createHeadTurn", () => {
	test("reads the pose: head and chest to the front at rest", () => {
		const { turn } = rigged();
		const frame = turn.frame();
		expect(frame.head.yaw).toBeCloseTo(0, 5);
		expect(frame.head.pitch).toBeCloseTo(0, 5);
		expect(frame.chestYaw).toBeCloseTo(0, 5);
		// The head bone stands 67 inches up; the eyes a little over it.
		expect(frame.eyes[1]).toBeGreaterThan(67 * 0.0254);
	});

	test("turns the head to look along an aim, the neck taking a share", () => {
		const { head, neck, rig, turn } = rigged();
		const before = neck.quaternion.clone();
		const aim = { pitch: 0.3, yaw: -0.8 };
		turn.turn(aim);
		expectAlong(facing(head, rig.headFront), aimDirection(aim));
		expect(neck.quaternion.angleTo(before)).toBeGreaterThan(0.1);
		expect(turn.frame().head.yaw).toBeCloseTo(aim.yaw, 5);
	});

	test("looks the same way whatever his mark and his clip do", () => {
		const { chest, head, rig, root, turn } = rigged();
		// Stood elsewhere, turned round, his chest bent by a clip.
		root.position.set(4, 0, -2);
		root.rotation.y = 2.1;
		chest.rotateY(0.5);
		chest.rotateX(-0.3);
		const aim = { pitch: -0.2, yaw: 2.6 };
		turn.turn(aim);
		expectAlong(facing(head, rig.headFront), aimDirection(aim));
	});

	test("a weight shows part of the turn over the clip's head", () => {
		const { head, rig, turn } = rigged();
		turn.turn({ pitch: 0, yaw: 1 }, 0.5);
		const half = facing(head, rig.headFront);
		expect(Math.atan2(half.x, half.z)).toBeCloseTo(0.5, 4);
	});

	test("release takes the turn off again, however often it was made", () => {
		const { head, neck, turn } = rigged();
		const headRest = head.quaternion.clone();
		const neckRest = neck.quaternion.clone();
		for (let frame = 0; frame < 3; frame += 1) {
			turn.release();
			turn.turn({ pitch: 0.4, yaw: 1.1 });
		}
		turn.release();
		expect(head.quaternion.angleTo(headRest)).toBeCloseTo(0, 6);
		expect(neck.quaternion.angleTo(neckRest)).toBeCloseTo(0, 6);
	});

	test("a head straight on the chest turns alone", () => {
		const root = new THREE.Group();
		const chest = new THREE.Bone();
		chest.name = "bip_spine_3";
		const head = new THREE.Bone();
		head.name = "bip_head";
		head.position.set(0, 1, 0);
		root.add(chest);
		chest.add(head);
		const rig = measureGazeRig(THREE, root);
		if (!rig) {
			throw new Error("the model has a head");
		}
		expect(rig.neck).toBeNull();
		const aim = { pitch: 0, yaw: 0.6 };
		createHeadTurn(THREE, rig).turn(aim);
		expectAlong(facing(head, rig.headFront), aimDirection(aim));
	});
});
