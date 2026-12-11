/**
 * The safe's choreography, as numbers over time. Nothing here draws: the
 * stage reads `pose` each frame and moves the model to match.
 *
 * A try spins the dial like a real combination lock (right past a full turn
 * to the first digit, left to the second, right, left), then the handle
 * answers: a jerk and a rattle for a wrong code, a full turn, bolts back and
 * the door swinging open for the right one, a bang for an explosion.
 */

export const TAU = Math.PI * 2;
/** One digit on the dial: ten numbers around the face. */
export const STEP = TAU / 10;

export interface SafePose {
	/** 0 bolts out (locked), 1 drawn back. */
	bolts: number;
	/** Dial turn in radians; digit n sits under the marker at n * STEP. */
	dial: number;
	/** 0 shut, 1 swung open. */
	door: number;
	/** Blast glow on the paint, 0 to 1. */
	flash: number;
	/** Handle turn in radians (negative opens). */
	handle: number;
	/** Light inside the safe, 0 to 1. */
	inner: number;
	ledGreen: number;
	ledRed: number;
	/** How hard the safe rattles, in scene units. */
	shake: number;
	/** Smoke puff progress, 0 (none) to 1 (gone). */
	smoke: number;
	/** Size of the whole safe, for a new safe arriving. */
	spawn: number;
}

export type PoseKey = keyof SafePose;
export type Ease = (t: number) => number;

export const REST: SafePose = {
	bolts: 0,
	dial: 0,
	door: 0,
	flash: 0,
	handle: 0,
	inner: 0,
	ledGreen: 0,
	ledRed: 0,
	shake: 0,
	smoke: 0,
	spawn: 1,
};

export const ease = {
	inCubic: (t: number) => t * t * t,
	inOutCubic: (t: number) =>
		t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2,
	linear: (t: number) => t,
	outBack: (t: number) => {
		const c = 1.4;
		return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
	},
	outCubic: (t: number) => 1 - (1 - t) ** 3,
	outElastic: (t: number) =>
		t === 0 || t === 1
			? t
			: 2 ** (-10 * t) * Math.sin(((t * 10 - 0.75) * TAU) / 3) + 1,
} satisfies Record<string, Ease>;

/** One value moving from `from` (or wherever it is) to `to`. */
export interface Clip {
	at: number;
	dur: number;
	ease?: Ease;
	from?: number;
	key: PoseKey;
	to: number;
}

/** Keys that only add movement; reduced motion leaves them out. */
const DECOR: ReadonlySet<PoseKey> = new Set(["shake", "flash", "smoke"]);

/** The four digits of a code, "0042" → [0, 0, 4, 2]. */
export function digitsOf(code: number): number[] {
	return String(Math.max(0, Math.min(9999, Math.trunc(code))))
		.padStart(4, "0")
		.split("")
		.map(Number);
}

/** Where the dial stops for `digit`, turning one way (`dir` −1 right, +1 left)
 *  from `from`, always moving at least a little and adding `turns` full turns. */
export function turnTo(
	from: number,
	digit: number,
	dir: -1 | 1,
	turns = 0
): number {
	const base = digit * STEP;
	const k = (from - base) / TAU;
	let to = base + (dir < 0 ? Math.floor(k) : Math.ceil(k)) * TAU;
	if (Math.abs(to - from) < 0.05) {
		to += dir * TAU;
	}
	return to + dir * turns * TAU;
}

/** The dial spin for one try, starting at `at`. */
export function spinClips(
	code: number,
	from: number,
	at: number
): { clips: Clip[]; end: number } {
	const clips: Clip[] = [];
	let t = at;
	let angle = from;
	digitsOf(code).forEach((digit, i) => {
		const dir = i % 2 === 0 ? -1 : 1;
		const to = turnTo(angle, digit, dir, i === 0 ? 1 : 0);
		const dur = Math.min(0.5, 0.16 + (Math.abs(to - angle) / TAU) * 0.22);
		clips.push({ at: t, dur, ease: ease.inOutCubic, key: "dial", to });
		t += dur + 0.04;
		angle = to;
	});
	return { clips, end: t };
}

/** A wrong code: the handle jerks and springs back, a red blink, a rattle. */
export function lockedClips(at: number): Clip[] {
	return [
		{ at, dur: 0.1, ease: ease.outCubic, key: "handle", to: 0.32 },
		{ at: at + 0.1, dur: 0.55, ease: ease.outElastic, key: "handle", to: 0 },
		{ at, dur: 0.45, ease: ease.outCubic, from: 0.05, key: "shake", to: 0 },
		{ at, dur: 0.08, key: "ledRed", to: 1 },
		{ at: at + 0.75, dur: 0.4, key: "ledRed", to: 0 },
	];
}

/** The right code: handle round, bolts back, the door swings open. Then,
 *  after a moment to look at the money, a new safe takes its place. */
export function unlockedClips(at: number): { clips: Clip[]; open: number } {
	const open = at + 0.8;
	return {
		clips: [
			{ at, dur: 0.12, key: "ledGreen", to: 1 },
			{ at, dur: 0.5, ease: ease.inOutCubic, key: "handle", to: -Math.PI / 2 },
			{ at: at + 0.38, dur: 0.32, ease: ease.inOutCubic, key: "bolts", to: 1 },
			{ at: open, dur: 1.4, ease: ease.outBack, key: "door", to: 1 },
			{ at: open + 0.1, dur: 0.9, ease: ease.outCubic, key: "inner", to: 1 },
			...respawnClips(open + 5),
		],
		open: open + 0.7,
	};
}

/** A blast: hard rattle, a hot glow on the paint, smoke, then a new safe. */
export function explodedClips(at: number): Clip[] {
	return [
		{ at, dur: 0.9, ease: ease.outCubic, from: 0.14, key: "shake", to: 0 },
		{ at, dur: 0.7, ease: ease.outCubic, from: 1, key: "flash", to: 0 },
		{ at, dur: 1.8, ease: ease.outCubic, from: 0, key: "smoke", to: 1 },
		{ at, dur: 0.08, key: "ledRed", to: 1 },
		...respawnClips(at + 1.1),
	];
}

/** The old safe shrinks away, everything resets, the new one pops in. */
export function respawnClips(at: number): Clip[] {
	const swap = at + 0.32;
	const reset: Clip[] = (Object.keys(REST) as PoseKey[])
		.filter((key) => key !== "spawn")
		.map((key) => ({ at: swap, dur: 0, key, to: REST[key] }));
	return [
		{ at, dur: 0.32, ease: ease.inCubic, key: "spawn", to: 0 },
		...reset,
		{ at: swap + 0.05, dur: 0.7, ease: ease.outBack, key: "spawn", to: 1 },
	];
}

interface Running extends Clip {
	start?: number;
}

/** Plays clips against one pose. Clips on the same key run in start order;
 *  each picks up the value where the one before left it. */
export class Timeline {
	readonly pose: SafePose = { ...REST };
	private clips: Running[] = [];
	private end = 0;

	private readonly reduced: boolean;

	constructor(reduced = false) {
		this.reduced = reduced;
	}

	add(clips: readonly Clip[]): void {
		for (const clip of clips) {
			if (this.reduced && DECOR.has(clip.key)) {
				continue;
			}
			const next = this.reduced ? { ...clip, dur: 0 } : { ...clip };
			this.clips.push(next);
			this.end = Math.max(this.end, next.at + next.dur);
		}
		this.clips.sort((a, b) => a.at - b.at);
	}

	/** True while anything is still moving at `now`. */
	busy(now: number): boolean {
		return now < this.end;
	}

	update(now: number): SafePose {
		const keep: Running[] = [];
		for (const clip of this.clips) {
			if (now < clip.at) {
				keep.push(clip);
				continue;
			}
			clip.start ??= clip.from ?? this.pose[clip.key];
			const p = clip.dur <= 0 ? 1 : Math.min(1, (now - clip.at) / clip.dur);
			const e = (clip.ease ?? ease.linear)(p);
			this.pose[clip.key] = clip.start + (clip.to - clip.start) * e;
			if (p < 1) {
				keep.push(clip);
			}
		}
		this.clips = keep;
		return this.pose;
	}
}
