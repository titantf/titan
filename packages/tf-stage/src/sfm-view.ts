// How the Easy SFM stage is seen: the scene's camera path (the shot), or the
// editor's free work camera, with the picked merc's ring; and the same shot
// without the ring for stills, GIFs and WebMs at their own size. Also aims
// the pointer into the scene, for picking a merc or a spot of the floor,
// and moves the work camera by hand.

import type * as Three from "three";

import type { Actor } from "./actor";
import type { Backdrop } from "./backdrop";
import type { CameraKey, Shot, Vec3 } from "./camera";
import { shotAt } from "./camera";
import type { Recordable } from "./export";
import type { FreeMove, ViewId } from "./free-view";
import { createFreeView } from "./free-view";
import type { LookRenderer } from "./look";
import { aimRay, screenPoint } from "./picking";
import type { SelectionRing } from "./selection";
import { createSelectionRing } from "./selection";
import type { StageCore } from "./stage-core";

/** What the view draws: the scene's shots and its cast. */
export interface ViewSource {
	actors: () => readonly Actor[];
	/** The camera path as shots in a frame of this aspect; none while no
	 * scene is shown. */
	keys: (aspect: number) => CameraKey[];
}

export interface SceneView {
	/** Points a ray through a canvas point from the camera on screen. */
	aim: (clientX: number, clientY: number) => Three.Raycaster;
	/** Wants drawing again: the work camera moved, the canvas resized. */
	readonly dirty: boolean;
	dispose: () => void;
	/** Draws scene second `t` on the canvas as the editor sees it. */
	draw: (t: number) => void;
	/** Moves the work camera by hand, taking the free view first. */
	move: (move: FreeMove, t: number) => void;
	/** For the exports: the shot, without the ring, at any size. */
	recordable: Recordable;
	ring: SelectionRing;
	/** Where a stage point shows on the canvas (client pixels), or null
	 * behind the camera. */
	screenOf: (point: Vec3) => [number, number] | null;
	/** The room the cameras have: how far they see, and the level floor
	 * the work camera stays above (null in a map, whose floor is its own). */
	setRoom: (far: number, floor: number | null) => void;
	setView: (view: ViewId, t: number) => void;
	/** The camera on screen as a shot: the work camera in the free view,
	 * else the scene's shot at second `t`; null while no scene is shown. */
	shot: (t: number) => Shot | null;
	/** True once after the work camera was moved somewhere and let go. */
	takeMoved: () => boolean;
	/** Marks the frame as wanting a draw. */
	touch: () => void;
	readonly view: ViewId;
}

/** The nearest the shot camera sees; the farthest it sees at least. */
const NEAR = 0.05;
const MIN_FAR = 100;

export function createSceneView(
	core: StageCore,
	look: LookRenderer,
	backdrop: Backdrop,
	canvas: HTMLCanvasElement,
	source: ViewSource
): SceneView {
	const { camera, kit, renderer, scene } = core;
	const { THREE } = kit;
	let dirty = true;
	let exporting = false;
	let view: ViewId = "shot";
	/** Where the shot camera looks, for the work camera to start round. */
	let target: Vec3 = [0, 1, 0];
	const touch = () => {
		dirty = true;
	};
	/** The work camera was moved and let go since the last takeMoved(). */
	let moved = false;
	const free = createFreeView(kit, canvas, touch, () => {
		moved = true;
		dirty = true;
	});
	const ring = createSelectionRing(THREE, scene);
	const ray = new THREE.Raycaster();

	function aspectNow(): number {
		const size = renderer.getSize(new THREE.Vector2());
		return size.y > 0 ? size.x / size.y : 1;
	}

	/** The shot camera where the path has it at second `t`. */
	function aimShot(t: number, aspect: number) {
		const keys = source.keys(aspect);
		if (keys.length > 0) {
			const shot = shotAt(keys, t);
			camera.position.set(...shot.position);
			camera.lookAt(...shot.target);
			camera.fov = shot.fov;
			({ target } = shot);
		}
		camera.aspect = aspect;
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
	}

	function render(t: number, viewer: Three.PerspectiveCamera, aspect: number) {
		backdrop.fit(aspect);
		ring.follow();
		const actors = source.actors();
		// Everyone is posed before anyone looks, so two mercs looking at
		// each other see this frame's heads, whoever is first in the cast.
		const eyes = new Map<string, Vec3 | null>();
		for (const actor of actors) {
			actor.update(t);
		}
		for (const actor of actors) {
			eyes.set(actor.merc.id, actor.eyes());
		}
		for (const actor of actors) {
			actor.face(viewer, (id) => eyes.get(id) ?? null);
		}
		look.render(scene, viewer);
	}

	/** The shot at second `t`, at the canvas's size now. */
	function drawAt(t: number) {
		const aspect = aspectNow();
		aimShot(t, aspect);
		render(t, camera, aspect);
	}

	function fit() {
		const { clientHeight, clientWidth } = canvas;
		if (clientWidth && clientHeight && !exporting) {
			renderer.setSize(clientWidth, clientHeight, false);
			dirty = true;
		}
	}
	const resizeObserver = new ResizeObserver(fit);
	resizeObserver.observe(canvas);
	fit();

	const recordable: Recordable = {
		canvas,
		drawAt,
		resize(width, height) {
			exporting = true;
			ring.hide(true);
			const ratio = renderer.getPixelRatio();
			renderer.setPixelRatio(1);
			renderer.setSize(width, height, false);
			return () => {
				renderer.setPixelRatio(ratio);
				exporting = false;
				ring.hide(false);
				fit();
			};
		},
	};

	function eye(): Three.PerspectiveCamera {
		return free.active ? free.camera : camera;
	}

	function setView(next: ViewId, t: number) {
		view = next;
		if (next === "free") {
			if (!free.active) {
				aimShot(t, aspectNow());
				free.start(camera, target);
			}
		} else {
			free.stop();
		}
		dirty = true;
	}

	return {
		aim(clientX, clientY) {
			eye().updateMatrixWorld();
			aimRay(ray, eye(), canvas, clientX, clientY);
			return ray;
		},
		get dirty() {
			return dirty;
		},
		screenOf(point) {
			const viewer = eye();
			viewer.updateMatrixWorld();
			return screenPoint(viewer, canvas, new THREE.Vector3(...point));
		},
		dispose() {
			resizeObserver.disconnect();
			free.dispose();
			ring.dispose();
		},
		draw(t) {
			dirty = false;
			if (!free.active) {
				drawAt(t);
				return;
			}
			const aspect = aspectNow();
			free.camera.aspect = aspect;
			free.camera.updateProjectionMatrix();
			render(t, free.camera, aspect);
		},
		move(move, t) {
			if (!free.active) {
				setView("free", t);
			}
			free.move(move);
		},
		recordable,
		ring,
		setRoom(far, floor) {
			for (const each of [camera, free.camera]) {
				each.near = NEAR;
				each.far = Math.max(MIN_FAR, far);
				each.updateProjectionMatrix();
			}
			free.setFloor(floor);
			dirty = true;
		},
		setView,
		shot(t) {
			if (free.active) {
				return free.shot();
			}
			const keys = source.keys(aspectNow());
			return keys.length > 0 ? shotAt(keys, t) : null;
		},
		takeMoved() {
			const was = moved;
			moved = false;
			return was;
		},
		touch,
		get view() {
			return view;
		},
	};
}
