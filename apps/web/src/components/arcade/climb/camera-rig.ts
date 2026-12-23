/**
 * The Climb's camera: three-quarters on and a little above the climber,
 * following him up. When the map is between him and the camera (a wall, a
 * roof, a fence) the camera comes in front of it. That is looked up in the
 * map's clearance grid, not by casting rays through the map's triangles,
 * so it costs next to nothing on any frame.
 */

import type { PlayStage } from "@hype/tf-stage";

import { type Vec3, wayHit } from "./clearance";
import { ARM_WAY, CAMERA } from "./layout";
import { toMap } from "./placement";
import type { LiveZone } from "./zones";

/** Never nearer to the climber than this, in metres. */
const ARM_MIN = 1.6;
/** Seconds between looks down the camera's line for the map in the way. */
const LOOK_EVERY = 0.12;
/** How far in front of the map the camera stops, in metres. */
const ROOM = 0.5;

export interface CameraRig {
	/** Moves the camera on; `focus` is the point it follows (stage). `aside`
	 * moves the picture right by that share of a wide screen, out from
	 * behind a panel. */
	sync: (
		focus: Vec3,
		live: LiveZone | null,
		shake: number,
		dt: number,
		aside: number
	) => void;
}

export function createCameraRig(stage: PlayStage, start: Vec3): CameraRig {
	const { THREE, camera } = stage;
	const way = new THREE.Vector3(...ARM_WAY);
	const focus = new THREE.Vector3(...start);
	let arm: number = CAMERA.distance;
	let armWanted: number = CAMERA.distance;
	let lookClock = 0;
	/** Where the picture stands now; null until the first frame. */
	let shown: number | null = null;

	/** How far the camera can stand out before the map is in the way. */
	function freeArm(live: LiveZone | null, distance: number): number {
		if (!live) {
			return distance;
		}
		const from: Vec3 = [focus.x, focus.y, focus.z];
		const to: Vec3 = [
			focus.x + way.x * distance,
			focus.y + way.y * distance,
			focus.z + way.z * distance,
		];
		const hit = wayHit(
			live.grid,
			toMap(live.frame, from),
			toMap(live.frame, to)
		);
		return hit === null ? distance : hit * distance;
	}

	/** Slides the picture to `aside`: at once on the first frame, then with
	 * the camera. A tall screen has its panel under the scene, not beside it. */
	function slide(aside: number, dt: number) {
		const wanted = camera.aspect > 1 ? aside : 0;
		const next =
			shown === null || Math.abs(wanted - shown) < 0.001
				? wanted
				: shown + (wanted - shown) * Math.min(1, dt * 6);
		if (next !== shown) {
			shown = next;
			const { aspect } = camera;
			camera.setViewOffset(aspect, 1, -next * aspect, 0, aspect, 1);
		}
	}

	function sync(
		target: Vec3,
		live: LiveZone | null,
		shake: number,
		dt: number,
		aside: number
	) {
		slide(aside, dt);
		focus.lerp(new THREE.Vector3(...target), Math.min(1, dt * 6));
		// A tall, narrow screen stands the camera farther out to fit the tower.
		const distance = CAMERA.distance * (camera.aspect < 1 ? 1.45 : 1);
		lookClock -= dt;
		if (lookClock <= 0) {
			lookClock = LOOK_EVERY;
			const free = freeArm(live, distance);
			armWanted = free < distance ? Math.max(ARM_MIN, free - ROOM) : distance;
		}
		// In quickly when something blocks the view, back out gently.
		const rate = armWanted < arm ? 12 : 2.5;
		arm += (armWanted - arm) * Math.min(1, dt * rate);
		const jolt = shake * 0.25;
		camera.position
			.copy(focus)
			.addScaledVector(way, arm)
			.add(
				new THREE.Vector3(
					(Math.random() - 0.5) * jolt,
					(Math.random() - 0.5) * jolt,
					0
				)
			);
		camera.lookAt(focus.x, focus.y + 0.5, focus.z);
	}

	return { sync };
}
