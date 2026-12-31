// The pace unusual effects run at: at most 30 frames a second, and never a
// step longer than a tenth of a second, so a tab that wakes up does not
// jump. Flat effects share one requestAnimationFrame loop here; the 3D halo
// (unusual-sprite.ts) keeps the same pace on the stage's own loop. They stand
// still on a page the player leaves (leaving.ts).

import { isLeaving } from "./leaving";

/** Seconds between two effect frames. */
export const EFFECT_FRAME_SECONDS = 1 / 30;
/** The longest step an effect takes, in seconds. */
export const MAX_EFFECT_STEP = 0.1;

type Tick = (dt: number) => void;
const ticks = new Set<Tick>();
let frame = 0;
let last = 0;
const FRAME_MS = EFFECT_FRAME_SECONDS * 1000;

function loop(now: number): void {
	frame = requestAnimationFrame(loop);
	const elapsed = now - last;
	if (elapsed < FRAME_MS - 2 || isLeaving()) {
		return;
	}
	last = now;
	const dt = Math.min(MAX_EFFECT_STEP, elapsed / 1000);
	for (const tick of ticks) {
		tick(dt);
	}
}

/** Runs `tick` on the shared 30 fps loop until the returned stop is called. */
export function startTicking(tick: Tick): () => void {
	ticks.add(tick);
	if (frame === 0) {
		last = performance.now();
		frame = requestAnimationFrame(loop);
	}
	return () => {
		ticks.delete(tick);
		if (ticks.size === 0 && frame !== 0) {
			cancelAnimationFrame(frame);
			frame = 0;
		}
	};
}
