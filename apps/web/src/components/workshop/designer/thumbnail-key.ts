import type { ThumbnailSpec } from "./thumbnail-draw";

/**
 * One key of what the card picture shows: it is redrawn when this changes.
 * `wave` is the bars of the sound's waveform, not how long the sound is: a cut
 * moved along the song is as long as before, and looks different.
 */
export const thumbnailKey = (
	spec: Omit<ThumbnailSpec, "samples">,
	wave: readonly number[]
): string =>
	JSON.stringify([
		spec.color,
		spec.kind.id,
		spec.look,
		spec.name,
		spec.picture,
		spec.quality,
		spec.text,
		wave,
	]);
