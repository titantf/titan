/**
 * Small game sounds for crate openings and purchases, all made on the fly
 * with the Web Audio API (oscillators, filtered noise and envelopes), so
 * there are no audio files to ship or license. One AudioContext is made the
 * first time a sound plays (always inside a user gesture) and everything runs
 * through a soft master gain and a compressor, so stacked sounds stay gentle.
 *
 * Safe to import on the server: nothing touches `window` until a sound plays.
 * The mute setting is in sfx-mute.ts, the audio graph and voices in
 * sfx-synth.ts, the sounds themselves in sfx-sounds.ts.
 */
import type { ItemQuality } from "@hype/contracts/items";
import { ITEM_QUALITIES, normalizeQuality } from "@hype/contracts/items";
import { isSfxMuted } from "./sfx-mute";
import type { SfxName } from "./sfx-sounds";
import { SOUNDS } from "./sfx-sounds";
import { getAudio } from "./sfx-synth";

export {
	isSfxMuted,
	setSfxMuted,
	useSfxMuted,
} from "./sfx-mute";
export type { SfxName } from "./sfx-sounds";

// ---------------------------------------------------------------------------
// Rarity
// ---------------------------------------------------------------------------

const HIGH_FROM = ITEM_QUALITIES.indexOf("Epic" satisfies ItemQuality);
const TOP_FROM = ITEM_QUALITIES.indexOf("Sacred" satisfies ItemQuality);

/** 0 low (Common..Rare), 1 high (Epic..Mythic), 2 top (Sacred..Titanium). Unknown = 0. */
export function rarityTier(quality: string | null | undefined): 0 | 1 | 2 {
	const known = normalizeQuality(quality);
	if (!known) {
		return 0;
	}
	const index = ITEM_QUALITIES.indexOf(known);
	if (index >= TOP_FROM) {
		return 2;
	}
	if (index >= HIGH_FROM) {
		return 1;
	}
	return 0;
}

const REVEAL_BY_TIER = ["reveal", "revealHigh", "revealTop"] as const;

/** The card-flip sound that fits a rarity. */
export function revealSfxFor(quality: string | null | undefined): SfxName {
	return REVEAL_BY_TIER[rarityTier(quality)];
}

/**
 * Plays one sound. Silent when muted, when the tab is hidden, on the server,
 * or where Web Audio is missing. Never throws. `volume` scales this sound
 * (default 1), `pitch` multiplies its frequencies (default 1).
 */
export function playSfx(
	name: SfxName,
	opts?: { volume?: number; pitch?: number }
): void {
	if (isSfxMuted()) {
		return;
	}
	if (typeof document !== "undefined" && document.hidden) {
		return;
	}
	try {
		const audio = getAudio();
		if (!audio) {
			return;
		}
		const { ctx, bus } = audio;
		const volume = Math.min(Math.max(opts?.volume ?? 1, 0), 2);
		if (volume === 0) {
			return;
		}
		const pitch = Math.min(Math.max(opts?.pitch ?? 1, 0.25), 4);
		const out = ctx.createGain();
		out.gain.value = volume;
		out.connect(bus);
		SOUNDS[name]({ ctx, out, pitch, t0: ctx.currentTime + 0.005 });
		// Let the per-sound gain go once everything in it has finished.
		setTimeout(() => out.disconnect(), 2500);
	} catch {
		// Audio is a nicety; never let it break the moment it decorates.
	}
}
