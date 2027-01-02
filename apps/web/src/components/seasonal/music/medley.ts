/* The Christmas medley: plays the carols on its own synth (./kit), written a
   little ahead of the audio clock. While the engine lets the audio rest, that
   clock stands still and nothing more is written. */

import { christmas } from "./christmas";
import { Kit } from "./kit";
import { mulberry32 } from "./rand";

const AHEAD = 1.2;
const TICK_MS = 200;

/** Starts the medley into `out`; returns what stops it. */
export function playMedley(ctx: AudioContext, out: AudioNode): () => void {
	const kit = new Kit(
		ctx,
		out,
		mulberry32(Math.floor(Math.random() * 2 ** 31))
	);
	const piece = christmas(kit);
	kit.fade.gain.value = piece.level;

	let bar = 0;
	let next = ctx.currentTime + 0.05;
	const tick = () => {
		const now = ctx.currentTime;
		if (next < now - 0.2) {
			// The timer fell behind (a busy or throttled tab): pick up from now
			// rather than piling up bars in the past
			next = now + 0.05;
		}
		while (next < now + AHEAD) {
			piece.bar(bar, next);
			bar += 1;
			// Read after the bar is written: each carol keeps its own time
			next += (piece.beats * 60) / piece.bpm;
		}
	};
	tick();
	const timer = window.setInterval(tick, TICK_MS);
	return () => {
		window.clearInterval(timer);
		kit.disconnect();
	};
}
