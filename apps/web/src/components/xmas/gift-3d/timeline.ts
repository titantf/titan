// The 3D present's moves over time, as plain numbers: the scene asks for the
// pose at a phase and a time and draws it. No three.js here, so the timing is
// tested on its own.

/**
 * `idle`: stands still. `waiting`: a gift is in it, so it gives a small
 * shake now and then. `shake`: it rattles hard (the open was pressed).
 * `untie`: the bow pops off and the ribbon drops. `open`: the lid lifts off
 * and lands beside the box, light comes up inside and the reward rises.
 * `unwrap`: the whole opening at once (shake, untie, open), for a present
 * opened with one tap (the advent door).
 */
export type GiftPhase =
	"idle" | "waiting" | "shake" | "untie" | "open" | "unwrap";

export interface GiftPose {
	/** 0 on the lid, 1 popped off and gone. */
	bowOff: number;
	/** Light inside the open box, 0 to 1. */
	glow: number;
	/** Lift of the whole present, in box units. */
	hop: number;
	/** 0 on the box, 1 lying beside it. */
	lidOpen: number;
	/** 0 tied, 1 dropped and gone. */
	ribbonOff: number;
	/** Lean left and right, radians. */
	tilt: number;
	/** Turn left and right, radians. */
	twist: number;
}

export interface RewardPose {
	/** 0 at rest, 1 fully shown. */
	opacity: number;
	/** 0 inside the box, 1 risen above it. */
	rise: number;
	/** Turn round its own axis, radians. */
	spin: number;
}

/** Seconds. */
export const TIMING = {
	/** One fade for reduced motion. */
	fade: 0.4,
	/** The lid's way from the box to the floor beside it. */
	lid: 0.9,
	/** How long the reward takes to rise. */
	rise: 0.9,
	/** Bow and ribbon coming off. */
	untie: 0.8,
	/** The unwrap's steps, from its start. */
	unwrap: { open: 0.95, rise: 1.5, shakeEnd: 0.55, untie: 0.45 },
	/** A waiting present: the first shake, then one every `every`. */
	wait: { every: 4.5, first: 1.2, length: 0.7 },
} as const;

/** After the lid is off, how long before the reward starts to rise. */
const RISE_AFTER_LID = 0.55;

const REST: GiftPose = {
	bowOff: 0,
	glow: 0,
	hop: 0,
	lidOpen: 0,
	ribbonOff: 0,
	tilt: 0,
	twist: 0,
};

const OPENED: GiftPose = {
	...REST,
	bowOff: 1,
	glow: 1,
	lidOpen: 1,
	ribbonOff: 1,
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** 0 before `start`, 1 after `start + length`, straight between. */
export const ramp = (t: number, start: number, length: number): number =>
	length <= 0 ? Number(t >= start) : clamp01((t - start) / length);

export const easeOut = (k: number): number => 1 - (1 - k) ** 3;

/** Overshoots a little before it settles: things pop out of the box. */
export const easeOutBack = (k: number): number => {
	const c = 1.4;
	return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2;
};

/** The small shake of a waiting present at `t` seconds. */
export function waitingShake(t: number): Pick<GiftPose, "hop" | "tilt"> {
	const { every, first, length } = TIMING.wait;
	if (t < first) {
		return { hop: 0, tilt: 0 };
	}
	const k = ((t - first) % every) / length;
	if (k >= 1) {
		return { hop: 0, tilt: 0 };
	}
	const envelope = Math.sin(k * Math.PI);
	return {
		hop: 0.04 * envelope * Math.abs(Math.sin(k * Math.PI * 3)),
		tilt: 0.09 * envelope * Math.sin(k * Math.PI * 6),
	};
}

/** The hard rattle of `shake`, `strength` 0 to 1. */
function rattle(
	t: number,
	strength: number
): Pick<GiftPose, "hop" | "tilt" | "twist"> {
	return {
		hop: 0.03 * strength * Math.abs(Math.sin(t * 19)),
		tilt: 0.12 * strength * Math.sin(t * 38),
		twist: 0.06 * strength * Math.sin(t * 29),
	};
}

const untied = (t: number) => ({
	bowOff: easeOut(ramp(t, 0, 0.55)),
	ribbonOff: ramp(t, 0.25, TIMING.untie - 0.25),
});

const opened = (t: number) => ({
	glow: easeOut(ramp(t, 0.25, 0.8)),
	lidOpen: ramp(t, 0, TIMING.lid),
});

/**
 * The present at `t` seconds into `phase`. `calm` (reduced motion, the
 * Quiet look): nothing shakes and every step is already done.
 */
export function giftPose(phase: GiftPhase, t: number, calm: boolean): GiftPose {
	if (calm) {
		if (phase === "untie") {
			return { ...REST, bowOff: 1, ribbonOff: 1 };
		}
		return phase === "open" || phase === "unwrap" ? OPENED : REST;
	}
	switch (phase) {
		case "waiting":
			return { ...REST, ...waitingShake(t) };
		case "shake":
			return { ...REST, ...rattle(t, 1) };
		case "untie":
			return { ...REST, ...untied(t) };
		case "open":
			return { ...REST, bowOff: 1, ribbonOff: 1, ...opened(t) };
		case "unwrap": {
			const { open, shakeEnd, untie } = TIMING.unwrap;
			const strength = t < shakeEnd ? Math.sin((t / shakeEnd) * Math.PI) : 0;
			return {
				...REST,
				...rattle(t, strength),
				...untied(t - untie),
				...opened(t - open),
			};
		}
		default:
			return REST;
	}
}

/**
 * Seconds from the start of `phase` before a reward may rise, or null when
 * the phase shows no reward (the box is shut).
 */
export function riseDelay(phase: GiftPhase): number | null {
	if (phase === "unwrap") {
		return TIMING.unwrap.rise;
	}
	return phase === "open" ? RISE_AFTER_LID : null;
}

/**
 * The reward's clock: seconds since it started to rise, counted from the
 * later of the phase's rise moment and the reward's arrival (a model that
 * loads late, or the next item of a gift), or null while it is hidden.
 * Times are in seconds on one clock.
 */
export function rewardClock(
	now: number,
	phase: GiftPhase,
	phaseStart: number,
	rewardSince: number
): number | null {
	const delay = riseDelay(phase);
	if (delay === null) {
		return null;
	}
	const from = Math.max(phaseStart + delay, rewardSince);
	return now < from ? null : now - from;
}

/** The reward `t` seconds into its rise (null: still hidden). */
export function rewardPose(t: number | null, calm: boolean): RewardPose {
	if (t === null) {
		return { opacity: 0, rise: 0, spin: 0 };
	}
	if (calm) {
		return { opacity: ramp(t, 0, TIMING.fade), rise: 1, spin: 0 };
	}
	return {
		opacity: ramp(t, 0, 0.25),
		rise: easeOutBack(ramp(t, 0, TIMING.rise)),
		// A slow sway once it is up, so the model shows its sides.
		spin: Math.sin(t * 0.7) * 0.5,
	};
}

/** True when two poses draw the same picture (the frame can be skipped). */
export function samePose<T extends object>(a: T, b: T): boolean {
	for (const key of Object.keys(a) as (keyof T)[]) {
		if (Math.abs(Number(a[key]) - Number(b[key])) > 1e-4) {
			return false;
		}
	}
	return true;
}
