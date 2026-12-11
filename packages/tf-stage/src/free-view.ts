// The editor's work camera: orbit, pan and zoom round the scene with the
// pointer (three's OrbitControls) or by hand (a button, a key, a slider),
// starting from the shot on screen. It only looks: the scene's shots and
// every export stay on the scene's own camera path. A screen that wants the
// work camera to be the shot keeps where it stops as a camera key
// (setShot in scene-edit.ts).

import type * as Three from "three";

import type { Shot, Vec3 } from "./camera";
import type { StageKit } from "./kit";
import { STAGE_EXTENT } from "./scene-schema";

/** "shot": the scene's camera path. "free": the work camera. */
export const VIEW_IDS = ["shot", "free"] as const;

export type ViewId = (typeof VIEW_IDS)[number];

/** The lowest the work camera goes over a floor, in metres. */
const MIN_EYE = 0.15;
const MIN_DISTANCE = 0.5;
const MAX_DISTANCE = 120;
/** The nearest the camera comes to looking straight down or up, radians. */
const POLE = 0.05;

/** A move of the work camera by hand; what is left out stays. */
export interface FreeMove {
	/** Puts the look point here; the camera keeps its side and distance. */
	lookAt?: Vec3;
	/** Round the look point: radians to the camera's right and up. */
	orbit?: readonly [number, number];
	/** Across the picture: shares of its height to the right and up. */
	pan?: readonly [number, number];
	/** Times closer: 2 halves the distance, 0.5 doubles it. */
	zoom?: number;
}

export interface FreeView {
	readonly active: boolean;
	readonly camera: Three.PerspectiveCamera;
	dispose: () => void;
	/** Moves the work camera by hand. */
	move: (move: FreeMove) => void;
	/** The floor the camera stays above (a stage without a map), or null
	 * where the floor is not level (in a map). */
	setFloor: (height: number | null) => void;
	/** Where the work camera is, as a shot. */
	shot: () => Shot;
	/** Takes over from a shot: the work camera where `from` is, looking at
	 * `target`, the pointer orbiting round it. */
	start: (from: Three.PerspectiveCamera, target: Vec3) => void;
	/** Gives the canvas back to the editor's clicks. */
	stop: () => void;
}

function clamp(value: number, low: number, high: number): number {
	return Math.min(high, Math.max(low, value));
}

/**
 * `changed` is called whenever the work camera moves (to draw again),
 * `settled` when a move that took it somewhere else is over: a drag let
 * go, a wheel step, a move by hand. A click that moved nothing is no move.
 */
export function createFreeView(
	kit: StageKit,
	canvas: HTMLCanvasElement,
	changed: () => void,
	settled: () => void
): FreeView {
	const { OrbitControls, THREE } = kit;
	const camera = new THREE.PerspectiveCamera();
	const controls = new OrbitControls(camera, canvas);
	let floor: number | null = 0;
	controls.enabled = false;
	controls.enableDamping = false;
	controls.minDistance = MIN_DISTANCE;
	controls.maxDistance = MAX_DISTANCE;
	controls.minPolarAngle = POLE;
	controls.maxPolarAngle = Math.PI - POLE;
	// One finger orbits; two pinch to zoom and slide to pan.
	controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

	/** Keeps the camera and its look point on the stage and over the floor. */
	function keepIn() {
		for (const point of [controls.target, camera.position]) {
			point.x = clamp(point.x, -STAGE_EXTENT, STAGE_EXTENT);
			point.y = clamp(point.y, -STAGE_EXTENT, STAGE_EXTENT);
			point.z = clamp(point.z, -STAGE_EXTENT, STAGE_EXTENT);
		}
		if (floor !== null) {
			controls.target.y = Math.max(controls.target.y, floor);
			camera.position.y = Math.max(camera.position.y, floor + MIN_EYE);
		}
	}
	const onChange = () => {
		keepIn();
		changed();
	};

	function shot(): Shot {
		const { position } = camera;
		const { target } = controls;
		return {
			fov: camera.fov,
			position: [position.x, position.y, position.z],
			target: [target.x, target.y, target.z],
		};
	}
	/** Where the camera is, to the millimetre, to tell a move from none. */
	function place(): string {
		const { position, target } = shot();
		return [...position, ...target].map((n) => n.toFixed(3)).join(" ");
	}
	let rested = place();
	const onEnd = () => {
		const now = place();
		if (now !== rested) {
			rested = now;
			settled();
		}
	};
	controls.addEventListener("change", onChange);
	controls.addEventListener("end", onEnd);

	return {
		get active() {
			return controls.enabled;
		},
		camera,
		dispose() {
			controls.removeEventListener("change", onChange);
			controls.removeEventListener("end", onEnd);
			controls.dispose();
		},
		move(move) {
			const { target } = controls;
			const offset = camera.position.clone().sub(target);
			if (move.lookAt) {
				target.set(...move.lookAt);
			}
			const ball = new THREE.Spherical().setFromVector3(offset);
			if (move.orbit) {
				ball.theta += move.orbit[0];
				ball.phi = clamp(ball.phi - move.orbit[1], POLE, Math.PI - POLE);
			}
			if (move.zoom && move.zoom > 0) {
				ball.radius = clamp(
					ball.radius / move.zoom,
					MIN_DISTANCE,
					MAX_DISTANCE
				);
			}
			if (move.pan) {
				camera.updateMatrixWorld();
				const tall =
					2 * ball.radius * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
				const right = new THREE.Vector3().setFromMatrixColumn(
					camera.matrixWorld,
					0
				);
				const up = new THREE.Vector3().setFromMatrixColumn(
					camera.matrixWorld,
					1
				);
				target
					.addScaledVector(right, move.pan[0] * tall)
					.addScaledVector(up, move.pan[1] * tall);
			}
			camera.position.copy(target).add(offset.setFromSpherical(ball));
			camera.lookAt(target);
			// Runs the controls' own limits; tells `changed` only if it moved.
			controls.update();
			keepIn();
			changed();
			onEnd();
		},
		setFloor(height) {
			floor = height;
		},
		shot,
		start(from, target) {
			camera.position.copy(from.position);
			camera.quaternion.copy(from.quaternion);
			camera.fov = from.fov;
			camera.near = from.near;
			camera.far = from.far;
			camera.aspect = from.aspect;
			camera.updateProjectionMatrix();
			controls.target.set(...target);
			controls.enabled = true;
			controls.update();
			rested = place();
			changed();
		},
		stop() {
			controls.enabled = false;
			changed();
		},
	};
}
