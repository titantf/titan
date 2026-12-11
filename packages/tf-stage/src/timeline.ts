// Where a merc's clip is at a moment of the scene: plain numbers, so a
// still, a scrub and every frame of a video land on the same pose.

/** How a merc plays its clip on the scene's clock. */
export interface ClipTiming {
	/** Seconds the clip takes to fade in over the pose before it. */
	blend: number;
	/** Holds the clip at this second of it, whatever the scene's clock. */
	freezeAt?: number | null;
	/** Repeats past its end; otherwise holds its last frame. */
	loop: boolean;
	/** Speed: 1 plays as TF2 does. */
	speed: number;
	/** The scene second the clip starts at. */
	start: number;
}

/** The clip's own second for `seconds` since it started. */
export function clipTime(
	seconds: number,
	duration: number,
	loop: boolean
): number {
	if (seconds <= 0 || duration <= 0) {
		return 0;
	}
	if (loop) {
		return seconds % duration;
	}
	return Math.min(seconds, duration);
}

/** 0 at 0, 1 at 1, easing in and out. */
export function smoothstep(x: number): number {
	const t = Math.min(1, Math.max(0, x));
	return t * t * (3 - 2 * t);
}

/** The clip's second and its weight over the pose under it, at scene
 * second `now`. Weight 0 means the merc stands in its pose. */
export function clipAt(
	timing: ClipTiming,
	duration: number,
	now: number
): { time: number; weight: number } {
	if (timing.freezeAt !== undefined && timing.freezeAt !== null) {
		return {
			time: Math.min(Math.max(timing.freezeAt, 0), duration),
			weight: 1,
		};
	}
	const since = (now - timing.start) * timing.speed;
	if (since < 0) {
		return { time: 0, weight: 0 };
	}
	const weight = timing.blend > 0 ? smoothstep(since / timing.blend) : 1;
	return { time: clipTime(since, duration, timing.loop), weight };
}
