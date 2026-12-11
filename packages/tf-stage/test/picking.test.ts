import { describe, expect, test } from "bun:test";
import {
	BoxGeometry,
	Group,
	Mesh,
	PerspectiveCamera,
	Raycaster,
	Vector3,
} from "three";

import type { Actor } from "../src/actor";
import { coverFit } from "../src/backdrop";
import type { BuiltMerc } from "../src/merc-build";
import { aimRay, floorPoint, pickActor } from "../src/picking";
import type { SceneMerc } from "../src/scene-schema";

/** A canvas 800 by 450 at the page's top left, as aimRay reads it. */
const canvas = {
	getBoundingClientRect: () => ({ height: 450, left: 0, top: 0, width: 800 }),
} as unknown as HTMLCanvasElement;

function cameraAt(
	position: [number, number, number],
	target: [number, number, number]
) {
	const camera = new PerspectiveCamera(30, 800 / 450, 0.05, 100);
	camera.position.set(...position);
	camera.lookAt(...target);
	camera.updateMatrixWorld();
	return camera;
}

describe("groundAt on the y = 0 plane", () => {
	test("the canvas middle lands on the point the camera looks at", () => {
		const ray = new Raycaster();
		aimRay(ray, cameraAt([0, 2, 6], [1, 0, -1]), canvas, 400, 225);
		const point = floorPoint(ray.ray.origin, ray.ray.direction);
		expect(point?.[0]).toBeCloseTo(1, 5);
		expect(point?.[1]).toBe(0);
		expect(point?.[2]).toBeCloseTo(-1, 5);
	});

	test("lower on the canvas is nearer the camera", () => {
		const ray = new Raycaster();
		const camera = cameraAt([0, 2, 6], [0, 0, 0]);
		aimRay(ray, camera, canvas, 400, 400);
		const near = floorPoint(ray.ray.origin, ray.ray.direction);
		expect(near?.[2]).toBeGreaterThan(0);
		expect(near?.[2]).toBeLessThan(6);
	});

	test("a ray over the horizon or along the floor meets no floor", () => {
		expect(
			floorPoint({ x: 0, y: 2, z: 0 }, { x: 0, y: 0.2, z: -1 })
		).toBeNull();
		expect(floorPoint({ x: 0, y: 2, z: 0 }, { x: 1, y: 0, z: 0 })).toBeNull();
		expect(floorPoint({ x: 0, y: 2, z: 0 }, { x: 0, y: -1, z: 0 })).toEqual([
			0, 0, 0,
		]);
	});
});

/** A merc stood in for by a 0.6 m by 1.8 m box at his mark. */
function boxMerc(id: string, x: number): Actor {
	const root = new Group();
	const body = new Mesh(new BoxGeometry(0.6, 1.8, 0.6));
	body.position.y = 0.9;
	root.add(body);
	const group = new Group();
	group.add(root);
	group.position.x = x;
	group.updateMatrixWorld(true);
	return {
		built: { root } as unknown as BuiltMerc,
		group,
		merc: { id, position: [x, 0, 0] } as SceneMerc,
	} as unknown as Actor;
}

describe("pick", () => {
	test("answers the merc under the point, the nearer of two, or nobody", () => {
		const ray = new Raycaster();
		const mercs = [boxMerc("left", -1), boxMerc("right", 1)];
		const camera = cameraAt([0, 1, 6], [0, 1, 0]);
		const toScreen = (x: number) => {
			const at = new Vector3(x, 1, 0).project(camera);
			return [((at.x + 1) / 2) * 800, ((1 - at.y) / 2) * 450] as const;
		};
		const [lx, ly] = toScreen(-1);
		aimRay(ray, camera, canvas, lx, ly);
		expect(pickActor(ray, mercs)).toBe("left");
		const [rx, ry] = toScreen(1);
		aimRay(ray, camera, canvas, rx, ry);
		expect(pickActor(ray, mercs)).toBe("right");
		aimRay(ray, camera, canvas, 400, 225);
		expect(pickActor(ray, mercs)).toBeNull();
		const front = boxMerc("front", 0);
		front.group.position.set(0, 0, 2);
		front.group.updateMatrixWorld(true);
		const behind = [boxMerc("back", 0), front];
		aimRay(ray, camera, canvas, 400, 225);
		expect(pickActor(ray, behind)).toBe("front");
	});
});

describe("coverFit", () => {
	test("a wide picture in a square frame keeps its middle, cut at the sides", () => {
		const { offset, repeat } = coverFit(2, 1);
		expect(repeat).toEqual([0.5, 1]);
		expect(offset).toEqual([0.25, 0]);
	});

	test("a square picture in a 16:9 frame is cut at the top and bottom", () => {
		const { offset, repeat } = coverFit(1, 16 / 9);
		expect(repeat[0]).toBe(1);
		expect(repeat[1]).toBeCloseTo(9 / 16, 9);
		expect(offset[1]).toBeCloseTo((1 - 9 / 16) / 2, 9);
	});

	test("the same shape fills as it is; no size at all leaves it be", () => {
		expect(coverFit(1.5, 1.5)).toEqual({ offset: [0, 0], repeat: [1, 1] });
		expect(coverFit(0, 1)).toEqual({ offset: [0, 0], repeat: [1, 1] });
	});
});
