// The sounds of lib/sfx.ts, by name: each one a short recipe of synth voices
// (sfx-synth.ts) on the notes below.

import type { Voice } from "./sfx-synth";
import { bell, clink, flip, noise, tone } from "./sfx-synth";

export type SfxName =
	| "crateRattle" // short wooden/metal knock, used 2-3x building up
	| "crateBurst" // lid pops: thump + bright noise swoosh
	| "reveal" // card flip, common/uncommon/rare
	| "revealHigh" // Epic, Legendary, Mythic: brighter two-note chime
	| "revealTop" // Sacred and above: rising arpeggio + shimmer, ~1.2 s
	| "tick" // tiny click for staggered reveals
	| "coin" // single coin clink
	| "purchase" // ka-ching: two coin clinks + register bell, ~0.6 s
	| "purchaseBig"; // purchase + a short fanfare for big buys (Titan+, bundles)

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;
const E6 = 1318.51;
const G6 = 1567.98;
const G4 = 392;

export const SOUNDS: Record<SfxName, (v: Voice) => void> = {
	coin: (v) => {
		clink(v, 0, 0.5);
	},
	crateBurst: (v) => {
		// Body thump.
		tone(v, { decay: 0.32, freq: 150, gain: 0.9, glide: 0.25, to: 45 });
		// Wood crack as the lid gives.
		noise(v, { decay: 0.06, filter: "bandpass", freq: 1400, gain: 0.5, q: 2 });
		// Bright swoosh rising out of the box.
		noise(v, {
			at: 0.02,
			attack: 0.04,
			decay: 0.38,
			filter: "bandpass",
			freq: 700,
			gain: 0.32,
			q: 1.2,
			to: 6500,
		});
		// A satisfying pop on top.
		tone(v, {
			at: 0.01,
			decay: 0.12,
			freq: 520,
			gain: 0.35,
			glide: 0.06,
			to: 1250,
			type: "triangle",
		});
	},
	crateRattle: (v) => {
		const wobble = 1 + (Math.random() - 0.5) * 0.08;
		// Two quick knocks of a wooden box against the floor.
		for (const [at, level] of [
			[0, 1],
			[0.065, 0.6],
		] as const) {
			tone(v, {
				at,
				decay: 0.11,
				freq: 210 * wobble,
				gain: 0.7 * level,
				glide: 0.08,
				to: 95 * wobble,
			});
			noise(v, {
				at,
				decay: 0.045,
				filter: "bandpass",
				freq: 950 * wobble,
				gain: 0.4 * level,
				q: 3,
			});
		}
		// The metal corner brackets catching.
		tone(v, {
			at: 0.03,
			decay: 0.05,
			freq: 1650 * wobble,
			gain: 0.07,
			type: "triangle",
		});
	},
	purchase: (v) => {
		// "Ka": the drawer catch and a soft thunk.
		noise(v, { decay: 0.03, filter: "bandpass", freq: 3200, gain: 0.35, q: 2 });
		tone(v, { decay: 0.1, freq: 130, gain: 0.45, glide: 0.08, to: 70 });
		// Two coins.
		clink(v, 0.06, 0.4, 2300);
		clink(v, 0.13, 0.35, 2550);
		// "Ching": the register bell.
		bell(v, 1760, 0.19, 0.28, 0.5);
		bell(v, 2217.46, 0.19, 0.12, 0.4);
	},
	purchaseBig: (v) => {
		SOUNDS.purchase(v);
		// A short warm brass fanfare: G4 C5 E5, then a held G5 over a chord.
		const steps = [
			[G4, 0.46, 0.09],
			[C5, 0.56, 0.09],
			[E5, 0.66, 0.09],
		] as const;
		for (const [freq, at, decay] of steps) {
			tone(v, {
				at,
				attack: 0.012,
				decay,
				freq,
				gain: 0.16,
				lowpass: 2400,
				type: "sawtooth",
			});
		}
		for (const [freq, level] of [
			[G5, 0.16],
			[E5, 0.1],
			[C5, 0.1],
		] as const) {
			tone(v, {
				at: 0.76,
				attack: 0.02,
				decay: 0.5,
				freq,
				gain: level,
				lowpass: 2600,
				type: "sawtooth",
			});
		}
		bell(v, C6 * 2, 0.76, 0.06, 0.6);
	},
	reveal: (v) => {
		flip(v);
		// A soft wooden pluck under the flip.
		tone(v, { at: 0.04, decay: 0.22, freq: E5, gain: 0.22, type: "triangle" });
		tone(v, { at: 0.04, decay: 0.14, freq: E5 * 2, gain: 0.06 });
	},
	revealHigh: (v) => {
		flip(v);
		// Two warm chimes, a fifth apart.
		bell(v, C6, 0.04, 0.24, 0.6);
		bell(v, G6, 0.15, 0.22, 0.7);
	},
	revealTop: (v) => {
		flip(v, 0.35);
		// Rising arpeggio.
		const notes = [C5, E5, G5, C6, E6];
		for (const [i, freq] of notes.entries()) {
			const at = 0.04 + i * 0.075;
			tone(v, { at, decay: 0.35, freq, gain: 0.2, type: "triangle" });
			tone(v, { at, decay: 0.25, freq: freq * 2, gain: 0.05 });
		}
		// A warm held chord under the last note.
		for (const freq of [C5, G5, C6]) {
			tone(v, {
				at: 0.34,
				attack: 0.06,
				decay: 0.85,
				freq,
				gain: 0.07,
				type: "sine",
			});
		}
		bell(v, G6, 0.34, 0.16, 0.85);
		// Shimmer: airy, slowly fading high noise.
		noise(v, {
			at: 0.3,
			attack: 0.12,
			decay: 0.8,
			filter: "highpass",
			freq: 6500,
			gain: 0.07,
			q: 0.5,
		});
	},
	tick: (v) => {
		tone(v, { decay: 0.025, freq: 2100, gain: 0.18, type: "triangle" });
		noise(v, { decay: 0.012, filter: "highpass", freq: 4000, gain: 0.08 });
	},
};
