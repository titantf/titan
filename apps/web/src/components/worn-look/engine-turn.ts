// The drag and idle turn of the worn look viewer (engine.ts): how the figure
// turns under a finger and what it does when left alone.

import type { ViewerOptions } from "./engine";

/** The figure's rest angle: turned a little, like the game's class portraits. */
export const REST_YAW = -0.42;
const SWAY = 0.3;
const SPIN_PER_SECOND = 0.45;
/** A spinning figure first faces the viewer this long (seconds)... */
export const FIRST_SPIN_AFTER = 4;
/** ...and starts again this long after a drag. */
const SPIN_AFTER = 1.5;
const DRAG_RADIANS_PER_PX = 0.011;

/**
 * Drag to turn, with a little carry after the finger lifts, plus what the
 * figure does when left alone (sway or spin). `step` gives the angle for
 * this frame, or null when nothing moved and the last picture still holds.
 */
export function createTurn(canvas: HTMLCanvasElement, options: ViewerOptions) {
	let userYaw = 0;
	let velocity = 0;
	let dragging = false;
	let lastX = 0;
	let moved = 0;
	let idle = 0;
	let spin = 0;
	let dirty = 3;
	const onDown = (e: PointerEvent) => {
		dragging = true;
		lastX = e.clientX;
		velocity = 0;
		moved = 0;
		canvas.setPointerCapture(e.pointerId);
	};
	const onMove = (e: PointerEvent) => {
		if (!dragging) {
			return;
		}
		const step = (e.clientX - lastX) * DRAG_RADIANS_PER_PX;
		moved += Math.abs(e.clientX - lastX);
		lastX = e.clientX;
		userYaw += step;
		velocity = step * 60;
		idle = 0;
		dirty = 2;
	};
	const onUp = (e: PointerEvent) => {
		dragging = false;
		if (canvas.hasPointerCapture(e.pointerId)) {
			canvas.releasePointerCapture(e.pointerId);
		}
	};
	// A figure can sit inside a link (the podium): a drag must not follow it.
	const onClick = (e: MouseEvent) => {
		if (moved > 6) {
			e.preventDefault();
			e.stopPropagation();
		}
	};
	canvas.addEventListener("click", onClick);
	canvas.addEventListener("pointerdown", onDown);
	canvas.addEventListener("pointermove", onMove);
	canvas.addEventListener("pointerup", onUp);
	canvas.addEventListener("pointercancel", onUp);

	const carry = (dt: number) => {
		if (!dragging && Math.abs(velocity) > 0.001) {
			userYaw += velocity * dt;
			velocity *= Math.exp(-dt * 3.2);
			dirty = 2;
		}
	};
	const alone = (dt: number, time: number): number => {
		const resting = !dragging;
		const wait = spin === 0 ? FIRST_SPIN_AFTER : SPIN_AFTER;
		if (options.turn === "spin" && resting && idle > wait) {
			spin += SPIN_PER_SECOND * dt;
		}
		if (options.turn !== "sway") {
			return 0;
		}
		// After a drag the figure eases back to face the room.
		if (resting && idle > 2.5) {
			userYaw *= Math.exp(-dt * 1.2);
		}
		return Math.sin(time * 0.55) * SWAY;
	};

	return {
		detach: () => {
			canvas.removeEventListener("click", onClick);
			canvas.removeEventListener("pointerdown", onDown);
			canvas.removeEventListener("pointermove", onMove);
			canvas.removeEventListener("pointerup", onUp);
			canvas.removeEventListener("pointercancel", onUp);
		},
		/** Asks for a fresh picture (after a resize, or when drawing resumes). */
		redraw: () => {
			dirty = 2;
		},
		step: (dt: number, time: number): number | null => {
			idle += dt;
			carry(dt);
			let sway = 0;
			if (options.animate) {
				sway = alone(dt, time);
				dirty = 2;
			}
			if (dirty <= 0) {
				return null;
			}
			dirty -= 1;
			return REST_YAW + userYaw + sway + spin;
		},
	};
}
