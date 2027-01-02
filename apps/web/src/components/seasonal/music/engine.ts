/* The holiday music's engine, fetched only the first time music starts. It
   plays one tune at a time, the Christmas medley (./medley) or Auld Lang Syne
   (./new-year-song), fades it in and out, and rests while the tab is hidden. */

import type { HolidayTune } from "@hype/contracts/holiday-music";

/** Overall loudness: 30%, background for browsing the site */
export const MUSIC_VOLUME = 0.3;
const FADE_OUT_SECS = 0.6;
/** A little after the fade out: silent for sure */
const SILENT_MS = 800;

type Play = (
	ctx: AudioContext,
	out: AudioNode
) => (() => void) | Promise<() => void>;

/** Each tune is a chunk of its own: nobody loads the one that is not on. */
const TUNES: Record<HolidayTune, () => Promise<Play>> = {
	christmas: () => import("./medley").then((m) => m.playMedley),
	"new-year": () => import("./new-year-song").then((m) => m.playNewYearSong),
};

const silence = () =>
	new Promise<void>((resolve) => {
		window.setTimeout(resolve, SILENT_MS);
	});

export function createMusic(ctx: AudioContext) {
	// Volume (on/off and hidden tab) -> a soft limiter -> speakers
	const level = ctx.createGain();
	level.gain.value = 0;
	const limit = ctx.createDynamicsCompressor();
	limit.threshold.value = -16;
	limit.knee.value = 10;
	limit.ratio.value = 4;
	limit.attack.value = 0.01;
	limit.release.value = 0.3;
	level.connect(limit).connect(ctx.destination);

	/** The tune that was asked for last */
	let wanted: HolidayTune | null = null;
	/** Stops the tune that sounds; null while none does */
	let stop: (() => void) | null = null;
	let playing = false;
	let hidden = document.visibilityState === "hidden";

	const ramp = (to: number, secs: number) => {
		const now = ctx.currentTime;
		const g = level.gain;
		g.cancelScheduledValues(now);
		g.setValueAtTime(g.value, now);
		g.linearRampToValueAtTime(to, now + secs);
	};

	const fadeIn = (secs: number) => {
		if (!playing || hidden) {
			return;
		}
		if (ctx.state !== "running") {
			ctx.resume().catch(() => undefined);
		}
		if (stop) {
			ramp(MUSIC_VOLUME, secs);
		}
	};

	const suspendSoon = (ms: number, still: () => boolean) => {
		window.setTimeout(() => {
			if (still()) {
				ctx.suspend().catch(() => undefined);
			}
		}, ms);
	};

	const change = async (tune: HolidayTune) => {
		if (tune === wanted) {
			return;
		}
		wanted = tune;
		if (stop) {
			const stopOld = stop;
			stop = null;
			ramp(0, FADE_OUT_SECS);
			await silence();
			stopOld();
		}
		try {
			const play = await TUNES[tune]();
			if (wanted !== tune) {
				return;
			}
			const stopThis = await play(ctx, level);
			if (wanted !== tune) {
				stopThis();
				return;
			}
			stop = stopThis;
			fadeIn(2.5);
		} catch {
			// Not loaded (no internet, say): the next press tries again
			if (wanted === tune) {
				wanted = null;
			}
		}
	};

	document.addEventListener("visibilitychange", () => {
		hidden = document.visibilityState === "hidden";
		if (hidden) {
			ramp(0, 0.2);
			suspendSoon(260, () => hidden);
		} else {
			fadeIn(1.2);
		}
	});

	return {
		/** Plays a tune, fading in; another one that plays fades out first. */
		play(tune: HolidayTune) {
			const resting = !playing;
			playing = true;
			if (resting) {
				fadeIn(2.5);
			}
			change(tune);
		},
		/** Fades out and lets the audio rest; `play` goes on from there. */
		pause() {
			if (!playing) {
				return;
			}
			playing = false;
			ramp(0, FADE_OUT_SECS);
			suspendSoon(SILENT_MS, () => !playing);
		},
		/** Whether a tune is loaded and playing (it may be resting). */
		sounding: () => playing && stop !== null,
	};
}

export type Music = ReturnType<typeof createMusic>;
