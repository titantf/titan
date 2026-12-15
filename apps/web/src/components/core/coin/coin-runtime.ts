// Draws every live currency on a page with one WebGL context (CoinStage).
// Each one is a 2D canvas; the stage renders the turning credits coin, lucky
// coin or gem once per frame size and copies it in. three.js loads with the
// first live one only.
import type { CoinKind, CoinStage } from "./coin-scene";

/** Seconds for one full turn: a steady, constant spin. */
export const TURN_SECONDS = 6;
/** The sweep light crosses the face every this many seconds... */
const SWEEP_EVERY = 5;
/** ...taking this long. */
const SWEEP_SECONDS = 1.4;
/** About 30 frames a second is plenty for a steady turn. */
const FRAME_MS = 1000 / 30;

interface Entry {
	ctx: CanvasRenderingContext2D;
	drawn: boolean;
	kind: CoinKind;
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

/**
 * Turn (radians past the rest pose) and sweep at `now` (ms), shared by
 * every live currency so they all turn together, round and round.
 */
export function coinPose(now: number): { turn: number; sweep: number } {
	const t = Math.max(0, now) / 1000;
	const turn = ((t % TURN_SECONDS) / TURN_SECONDS) * Math.PI * 2;
	const s = (t % SWEEP_EVERY) / SWEEP_SECONDS;
	return { sweep: s <= 1 ? s : -1, turn };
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
		const { turn, sweep } = coinPose(now);
		const kinds = new Set(shown.map((e) => e.kind));
		for (const kind of kinds) {
			s.use(kind);
			s.turn(turn, sweep);
			for (const e of shown) {
				if (e.kind !== kind) {
					continue;
				}
				s.draw(e.ctx, e.px);
				if (!e.drawn) {
					e.drawn = true;
					e.onFirstFrame();
				}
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
 * Starts drawing the turning `kind` into `canvas` (`px` device pixels
 * square) while it is visible. `onFirstFrame` runs once the first frame is
 * in, `onFail` when WebGL is not available. Returns the controls.
 */
export function addLiveCoin(
	canvas: HTMLCanvasElement,
	px: number,
	onFirstFrame: () => void,
	onFail: () => void,
	kind: CoinKind = "credits"
): { setVisible: (visible: boolean) => void; stop: () => void } {
	const ctx = canvas.getContext("2d");
	if (!ctx) {
		onFail();
		return { setVisible: () => undefined, stop: () => undefined };
	}
	canvas.width = px;
	canvas.height = px;
	const entry: Entry = {
		ctx,
		drawn: false,
		kind,
		onFirstFrame,
		px,
		visible: false,
	};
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
