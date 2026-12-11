// Draws every live coin on a page with one WebGL context (CoinStage). Each
// coin is a 2D canvas; the stage renders the turning coin once per frame
// size and copies it in. three.js loads with the first live coin only.
import type { CoinStage } from "./coin-scene";

/** Seconds for one full turn (a slow turn). */
export const TURN_SECONDS = 9;
/** The sweep light crosses the face every this many seconds... */
const SWEEP_EVERY = 5;
/** ...taking this long. */
const SWEEP_SECONDS = 1.4;
/** About 30 frames a second is plenty for a slow turn. */
const FRAME_MS = 1000 / 30;

interface Entry {
	ctx: CanvasRenderingContext2D;
	drawn: boolean;
	onFirstFrame: () => void;
	px: number;
	visible: boolean;
}

const entries = new Set<Entry>();
let stage: Promise<CoinStage | null> | null = null;
let raf = 0;
let last = 0;

function loadStage(): Promise<CoinStage | null> {
	stage ??= import("./coin-scene")
		.then(({ CoinStage: Stage }) => new Stage({ mapSize: 512 }))
		.catch(() => null);
	return stage;
}

/** Turn and sweep at `now` (ms), shared by every coin so they turn together. */
export function coinPose(now: number): { yaw: number; sweep: number } {
	const t = Math.max(0, now) / 1000;
	const yaw = -0.42 + ((t % TURN_SECONDS) / TURN_SECONDS) * Math.PI * 2;
	const s = (t % SWEEP_EVERY) / SWEEP_SECONDS;
	return { sweep: s <= 1 ? s : -1, yaw };
}

function tick(now: number) {
	raf = 0;
	const shown = [...entries].filter((e) => e.visible);
	if (shown.length === 0 || document.hidden) {
		return;
	}
	raf = requestAnimationFrame(tick);
	if (now - last < FRAME_MS) {
		return;
	}
	last = now;
	stage?.then((s) => {
		if (!s) {
			return;
		}
		const { yaw, sweep } = coinPose(now);
		s.pose(yaw, sweep);
		for (const e of shown) {
			s.draw(e.ctx, e.px);
			if (!e.drawn) {
				e.drawn = true;
				e.onFirstFrame();
			}
		}
	});
}

function wake() {
	if (!raf && typeof requestAnimationFrame === "function") {
		raf = requestAnimationFrame(tick);
	}
}

if (typeof document !== "undefined") {
	document.addEventListener("visibilitychange", wake);
}

/**
 * Starts drawing the turning coin into `canvas` (`px` device pixels square)
 * while `isVisible()` is true. `onFirstFrame` runs once the first frame is
 * in, `onFail` when WebGL is not available. Returns the stop function.
 */
export function addLiveCoin(
	canvas: HTMLCanvasElement,
	px: number,
	onFirstFrame: () => void,
	onFail: () => void
): { setVisible: (visible: boolean) => void; stop: () => void } {
	const ctx = canvas.getContext("2d");
	if (!ctx) {
		onFail();
		return { setVisible: () => undefined, stop: () => undefined };
	}
	canvas.width = px;
	canvas.height = px;
	const entry: Entry = { ctx, drawn: false, onFirstFrame, px, visible: false };
	entries.add(entry);
	loadStage().then((s) => {
		if (!s) {
			entries.delete(entry);
			onFail();
			return;
		}
		wake();
	});
	return {
		setVisible: (visible) => {
			entry.visible = visible;
			if (visible) {
				wake();
			}
		},
		stop: () => {
			entries.delete(entry);
		},
	};
}
