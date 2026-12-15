import { describe, expect, test } from "bun:test";

import { CHIN, CROWN, toStage, trackHead } from "../src/head-track";

const THREE = await import("three");

/** The one thing a list must hold, or the test fails here. */
function one<T>(list: readonly T[], at = 0): T {
	const found = list[at];
	if (found === undefined) {
		throw new Error(`nothing at ${at}`);
	}
	return found;
}

/** A merc's mark with a head bone on a neck that his clip bends forward. */
function rig() {
	const space = new THREE.Group();
	const neck = new THREE.Object3D();
	neck.position.set(0, 1.5, 0);
	const head = new THREE.Object3D();
	head.position.set(0, 0.2, 0);
	neck.add(head);
	space.add(neck);
	return { head, neck, space };
}

describe("trackHead", () => {
	test("gives his crown and chin at every pose through the clip", () => {
		const { head, neck, space } = rig();
		const shares: number[] = [];
		const points = trackHead(THREE, {
			head,
			height: 2,
			poseAt: (share) => {
				shares.push(share);
				neck.rotation.x = (share * Math.PI) / 2;
			},
			samples: 3,
			space,
		});
		expect(shares).toEqual([0, 0.5, 1]);
		expect(points).toHaveLength(6);
		const crown = one(points);
		const chin = one(points, 1);
		expect(crown[1]).toBeCloseTo(1.7 + 2 * CROWN);
		expect(chin[1]).toBeCloseTo(1.7 - 2 * CHIN);
		// Bent right over at the end, his head is out in front at neck height.
		const last = one(points, 4);
		expect(last[2]).toBeCloseTo(0.2);
		expect(last[1]).toBeCloseTo(1.5 + 2 * CROWN);
	});

	test("one pose when he plays no clip", () => {
		const { head, space } = rig();
		const points = trackHead(THREE, {
			head,
			height: 2,
			poseAt: () => undefined,
			samples: 1,
			space,
		});
		expect(points).toHaveLength(2);
	});

	test("measures in his mark's space, so moving the mark moves them", () => {
		const { head, space } = rig();
		space.position.set(4, 0, 0);
		const points = trackHead(THREE, {
			head,
			height: 2,
			poseAt: () => undefined,
			samples: 1,
			space,
		});
		expect(one(points)[0]).toBeCloseTo(0);
		space.position.set(-3, 0.5, 0);
		const crown = one(toStage(THREE, space, points));
		expect(crown[0]).toBeCloseTo(-3);
		expect(crown[1]).toBeCloseTo(0.5 + 1.7 + 2 * CROWN);
	});
});
