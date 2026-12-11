// The scene editor on a stage's canvas, all with the pointer:
//
//   A merc: press to pick him and drag him over the floor. Shift+drag, the
//   wheel over him or Q and E (15 degree steps) turn him. Alt+drag turns
//   his head. Escape puts him back mid drag, Delete takes him away. A
//   tool (setTool) makes a plain drag turn him or his head instead, for a
//   screen's buttons and for touch.
//
//   Empty space: a click drops the pick. In the free view a drag orbits
//   the camera, the wheel or a pinch zooms it, a right or two finger drag
//   slides it. With the `camera` option the editor takes the free view for
//   these by itself, so the camera is moved straight from the shot.
//
// The scene stays the screen's: the editor changes the stage at once and
// tells the screen what ended up where (onPlace, onGaze, onShot), so the
// screen can keep its document. Every action is also a stage method
// (place, gaze, select, moveCamera) for buttons.

import type { Shot } from "./camera";
import { GAZE_PITCH, GAZE_YAW } from "./gaze";
import { normalizeFacing } from "./scene-edit";
import type { SceneGaze, SceneMerc } from "./scene-schema";
import type { SfmStage } from "./sfm-stage";

export interface SceneEditorEvents {
	/** A merc's head was turned by hand and let go there. */
	onGaze?: (id: string, gaze: SceneGaze) => void;
	/** A merc was moved or turned and let go there. */
	onPlace: (
		id: string,
		position: [number, number, number],
		facing: number
	) => void;
	/** Delete was pressed with this merc picked. */
	onRemove: (id: string) => void;
	/** The pick changed: a merc's id, or null for nobody. */
	onSelect: (id: string | null) => void;
	/** The camera was moved somewhere and let go. The stage shows it in its
	 * free view; stage.keepShot() makes it the scene's shot. */
	onShot?: (shot: Shot) => void;
}

/** What a plain drag on a merc does: moves him over the floor, turns him,
 * or turns his head. */
export const EDIT_TOOLS = ["move", "turn", "look"] as const;

export type EditTool = (typeof EDIT_TOOLS)[number];

export interface SceneEditorOptions {
	/** Presses and the wheel on empty space move the camera straight from
	 * the shot: the editor takes the free view for them, and gives it back
	 * after a click that moved nothing. Off by default: the camera then
	 * only moves once the screen has set the free view. */
	camera?: boolean;
	/** The tool to start with; "move" by default. */
	tool?: EditTool;
}

export interface SceneEditor {
	dispose: () => void;
	setTool: (tool: EditTool) => void;
	readonly tool: EditTool;
}

/** One turn step of Q and E. */
export const TURN_STEP = Math.PI / 12;
/** Radians a Shift+drag turns per pixel. */
const DRAG_TURN = 0.012;
/** Radians a head turns per pixel of an Alt+drag. */
const DRAG_LOOK = 0.008;
/** Radians the wheel turns per pixel it scrolls. */
const WHEEL_TURN = 0.003;
/** How far a press may move and still be a click, in pixels. */
const CLICK_SLOP = 5;

type Turn = Extract<SceneGaze, { at: "turn" }>;

interface Drag {
	/** From his feet on screen to the pointer at the press, in pixels: a
	 * move puts his feet on the floor under the pointer minus this, so he
	 * keeps under the pointer and goes as far as it does at his depth. */
	grab: [number, number];
	id: string;
	mode: EditTool;
	moved: boolean;
	pointer: number;
	/** 1 when he faces the camera (his left is the picture's right), -1
	 * with his back to it: a head follows the pointer either way. */
	side: 1 | -1;
	startFacing: number;
	startGaze: SceneGaze | null;
	startPosition: [number, number, number];
	startX: number;
	startY: number;
}

function clamp(value: number, limit: number): number {
	return Math.min(limit, Math.max(-limit, value));
}

export function createSceneEditor(
	stage: SfmStage,
	canvas: HTMLCanvasElement,
	events: SceneEditorEvents,
	options: SceneEditorOptions = {}
): SceneEditor {
	const moveCamera = options.camera === true;
	let tool: EditTool = options.tool ?? "move";
	let drag: Drag | null = null;
	/** A press on empty space: a click if it does not move. `took` when the
	 * editor took the free view for it. */
	let press: { took: boolean; x: number; y: number } | null = null;
	const pointers = new Set<number>();
	const previous = {
		tabIndex: canvas.tabIndex,
		touchAction: canvas.style.touchAction,
	};
	canvas.tabIndex = 0;
	canvas.style.touchAction = "none";
	const unwatch = stage.watchCamera((shot) => events.onShot?.(shot));

	function mercNow(id: string) {
		return stage.scene?.mercs.find((merc) => merc.id === id) ?? null;
	}

	function pickMerc(id: string | null) {
		if (stage.selected !== id) {
			stage.select(id);
			events.onSelect(id);
		}
	}

	/** Takes the free view for a camera gesture that starts in the shot;
	 * answers whether it did. */
	function takeCamera(): boolean {
		if (!(moveCamera && stage.scene) || stage.view === "free") {
			return false;
		}
		stage.setView("free");
		return true;
	}

	function letGo({ id, mode }: Pick<Drag, "id" | "mode">) {
		const merc = mercNow(id);
		if (!merc) {
			return;
		}
		if (mode === "look") {
			if (merc.gaze) {
				events.onGaze?.(id, merc.gaze);
			}
			return;
		}
		stage.place(id, {});
		events.onPlace(id, [...merc.position], merc.facing);
	}

	/** Puts the dragged merc back as he was when the drag started. */
	function cancelDrag() {
		if (!drag) {
			return;
		}
		const { id, mode, pointer, startFacing, startGaze, startPosition } = drag;
		drag = null;
		if (canvas.hasPointerCapture(pointer)) {
			canvas.releasePointerCapture(pointer);
		}
		if (mode === "look") {
			stage.gaze(id, startGaze);
		} else {
			stage.place(id, { facing: startFacing, position: startPosition });
		}
	}

	function turn(id: string, by: number) {
		const merc = mercNow(id);
		if (merc) {
			stage.place(id, { facing: normalizeFacing(merc.facing + by) });
			letGo({ id, mode: "turn" });
		}
	}

	/** 1 when the merc faces the camera on screen, -1 with his back to it. */
	function sideOf(merc: SceneMerc): 1 | -1 {
		const camera = stage.shot()?.position;
		if (!camera) {
			return 1;
		}
		const towards =
			Math.sin(merc.facing) * (camera[0] - merc.position[0]) +
			Math.cos(merc.facing) * (camera[2] - merc.position[2]);
		return towards >= 0 ? 1 : -1;
	}

	function onPointerDown(event: PointerEvent) {
		pointers.add(event.pointerId);
		if (pointers.size > 1) {
			// A second finger: the gesture is the camera's, not a drag.
			cancelDrag();
			press = null;
			takeCamera();
			return;
		}
		const primary = event.pointerType !== "mouse" || event.button === 0;
		const id = primary ? stage.pick(event.clientX, event.clientY) : null;
		const merc = id ? mercNow(id) : null;
		if (!(id && merc)) {
			const took = takeCamera();
			press = primary ? { took, x: event.clientX, y: event.clientY } : null;
			return;
		}
		// The work camera must not orbit while a merc is dragged.
		event.stopImmediatePropagation();
		event.preventDefault();
		canvas.focus({ preventScroll: true });
		pickMerc(id);
		const feet = stage.screenAt(merc.position);
		let mode = tool;
		if (event.altKey) {
			mode = "look";
		} else if (event.shiftKey) {
			mode = "turn";
		}
		drag = {
			grab: feet ? [event.clientX - feet[0], event.clientY - feet[1]] : [0, 0],
			id,
			mode,
			moved: false,
			pointer: event.pointerId,
			side: sideOf(merc),
			startFacing: merc.facing,
			startGaze: merc.gaze,
			startPosition: [...merc.position],
			startX: event.clientX,
			startY: event.clientY,
		};
		canvas.setPointerCapture(event.pointerId);
	}

	/** The head turned by hand as far as the pointer has gone. */
	function lookNow(from: Drag, event: PointerEvent): Turn {
		const start: Pick<Turn, "pitch" | "yaw"> =
			from.startGaze?.at === "turn" ? from.startGaze : { pitch: 0, yaw: 0 };
		const across = (event.clientX - from.startX) * DRAG_LOOK * from.side;
		const up = (from.startY - event.clientY) * DRAG_LOOK;
		return {
			at: "turn",
			pitch: clamp(start.pitch + up, GAZE_PITCH),
			yaw: clamp(start.yaw + across, GAZE_YAW),
		};
	}

	function onPointerMove(event: PointerEvent) {
		if (!drag || event.pointerId !== drag.pointer) {
			return;
		}
		drag.moved = true;
		if (drag.mode === "look") {
			stage.gaze(drag.id, lookNow(drag, event));
			return;
		}
		if (drag.mode === "turn") {
			const facing =
				drag.startFacing + (event.clientX - drag.startX) * DRAG_TURN;
			stage.place(
				drag.id,
				{ facing: normalizeFacing(facing) },
				{ reframe: false }
			);
			return;
		}
		const floor = stage.groundAt(
			event.clientX - drag.grab[0],
			event.clientY - drag.grab[1]
		);
		if (floor) {
			stage.place(drag.id, { position: floor }, { reframe: false });
		}
	}

	function onPointerUp(event: PointerEvent) {
		pointers.delete(event.pointerId);
		if (drag && event.pointerId === drag.pointer) {
			const done = drag;
			drag = null;
			if (canvas.hasPointerCapture(event.pointerId)) {
				canvas.releasePointerCapture(event.pointerId);
			}
			if (done.moved) {
				letGo(done);
			}
			return;
		}
		if (
			press &&
			Math.hypot(event.clientX - press.x, event.clientY - press.y) <= CLICK_SLOP
		) {
			if (press.took) {
				// A click moved no camera: the shot is on screen again.
				stage.setView("shot");
			}
			pickMerc(null);
		}
		press = null;
	}

	function onPointerCancel(event: PointerEvent) {
		pointers.delete(event.pointerId);
		if (drag && event.pointerId === drag.pointer) {
			cancelDrag();
		}
		press = null;
	}

	function onKeyDown(event: KeyboardEvent) {
		if (event.key === "Escape" && drag) {
			event.preventDefault();
			cancelDrag();
			return;
		}
		const id = stage.selected;
		if (!id || drag) {
			return;
		}
		const key = event.key.toLowerCase();
		if (key === "q" || key === "e") {
			event.preventDefault();
			turn(id, key === "q" ? TURN_STEP : -TURN_STEP);
		} else if (event.key === "Delete" || event.key === "Backspace") {
			event.preventDefault();
			events.onRemove(id);
		}
	}

	function onWheel(event: WheelEvent) {
		if (drag) {
			return;
		}
		const id = stage.selected;
		if (!id || stage.pick(event.clientX, event.clientY) !== id) {
			// Off the picked merc the wheel is the camera's zoom.
			takeCamera();
			return;
		}
		// Over the picked merc the wheel turns him, not the camera's zoom.
		event.preventDefault();
		event.stopImmediatePropagation();
		turn(id, -event.deltaY * WHEEL_TURN);
	}

	const capture = { capture: true } as const;
	canvas.addEventListener("pointerdown", onPointerDown, capture);
	canvas.addEventListener("pointermove", onPointerMove);
	canvas.addEventListener("pointerup", onPointerUp);
	canvas.addEventListener("pointercancel", onPointerCancel);
	canvas.addEventListener("keydown", onKeyDown);
	canvas.addEventListener("wheel", onWheel, { capture: true, passive: false });

	return {
		dispose() {
			cancelDrag();
			unwatch();
			canvas.removeEventListener("pointerdown", onPointerDown, capture);
			canvas.removeEventListener("pointermove", onPointerMove);
			canvas.removeEventListener("pointerup", onPointerUp);
			canvas.removeEventListener("pointercancel", onPointerCancel);
			canvas.removeEventListener("keydown", onKeyDown);
			canvas.removeEventListener("wheel", onWheel, capture);
			canvas.tabIndex = previous.tabIndex;
			canvas.style.touchAction = previous.touchAction;
		},
		setTool(next) {
			tool = next;
		},
		get tool() {
			return tool;
		},
	};
}
