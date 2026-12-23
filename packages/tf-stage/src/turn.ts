// Turning a merc by hand: drag to turn it, let go and it coasts; a click
// (a press that barely moved) spins it once around, or does what the stage
// asks for.

const DRAG_SPEED = 0.012;
const COAST = 0.92;
const SPIN_SPEED = 9;
/** A press that moved less than this, in pixels, is a click. */
const CLICK_SLOP = 4;

export interface Turner {
	dispose: () => void;
	setYaw: (yaw: number) => void;
	spin: () => void;
	/** Advances the turn; answers the yaw now, in radians. */
	step: (delta: number) => number;
}

export function createTurner(
	canvas: HTMLCanvasElement,
	startYaw: number,
	interactive: boolean,
	reducedMotion: boolean,
	/** What a click does; a spin by default. */
	onClick?: () => void
): Turner {
	let yaw = startYaw;
	let velocity = 0;
	let spinLeft = 0;
	let dragging = false;
	let lastX = 0;
	let moved = 0;

	const spin = () => {
		if (!reducedMotion) {
			spinLeft = Math.PI * 2;
		}
	};
	const onDown = (event: PointerEvent) => {
		dragging = true;
		moved = 0;
		lastX = event.clientX;
		velocity = 0;
		spinLeft = 0;
		canvas.setPointerCapture(event.pointerId);
	};
	const onMove = (event: PointerEvent) => {
		if (!dragging) {
			return;
		}
		const dx = event.clientX - lastX;
		lastX = event.clientX;
		moved += Math.abs(dx);
		velocity = dx * DRAG_SPEED;
		yaw += velocity;
	};
	const onUp = () => {
		if (dragging && moved < CLICK_SLOP) {
			(onClick ?? spin)();
		}
		dragging = false;
	};
	const onCancel = () => {
		dragging = false;
	};
	if (interactive) {
		canvas.addEventListener("pointerdown", onDown);
		canvas.addEventListener("pointermove", onMove);
		canvas.addEventListener("pointerup", onUp);
		canvas.addEventListener("pointercancel", onCancel);
	}

	return {
		dispose() {
			canvas.removeEventListener("pointerdown", onDown);
			canvas.removeEventListener("pointermove", onMove);
			canvas.removeEventListener("pointerup", onUp);
			canvas.removeEventListener("pointercancel", onCancel);
		},
		setYaw(next) {
			yaw = next;
			velocity = 0;
			spinLeft = 0;
		},
		spin,
		step(delta) {
			if (dragging) {
				return yaw;
			}
			if (spinLeft > 0) {
				const turn = Math.min(
					spinLeft,
					delta * SPIN_SPEED * Math.max(0.25, spinLeft / Math.PI)
				);
				yaw += turn;
				spinLeft -= turn;
			} else {
				yaw += velocity;
				velocity *= COAST;
			}
			return yaw;
		},
	};
}
