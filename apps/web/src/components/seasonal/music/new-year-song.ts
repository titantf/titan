/* Auld Lang Syne for the New Year (#7052): titan.tf's own recording, looped on
   the audio clock. What rings past its last bar is mixed into its start, so a
   loop of exactly SONG_SECONDS has no gap and no seam. */

/** The Spawn Music file, through the site's own address (app/item-sounds). */
export const SONG_URL = "/item-sounds/78/newyear_auld_lang_syne.mp3";
/** One time round (game/custom/new-year-music). */
export const SONG_SECONDS = 103.56;
/** Evens it out with the medley. */
const SONG_LEVEL = 0.42;
/** Silence an mp3 carries after the music (731 samples). */
const MP3_TAIL = 731 / 44_100;

/**
 * Where the music starts and ends in the decoded file. Most browsers cut the
 * silence an mp3 has around its music; one that leaves it in gives a longer
 * sound, and the loop then begins after the silence at the front.
 */
export function songLoop(duration: number): { end: number; start: number } {
	const start = Math.max(0, duration - SONG_SECONDS - MP3_TAIL);
	return { end: Math.min(duration, start + SONG_SECONDS), start };
}

/** Fetches the song and loops it into `out`; returns what stops it. */
export async function playNewYearSong(
	ctx: AudioContext,
	out: AudioNode
): Promise<() => void> {
	const response = await fetch(SONG_URL);
	if (!response.ok) {
		throw new Error(`The New Year song answered ${response.status}`);
	}
	const sound = await ctx.decodeAudioData(await response.arrayBuffer());
	const { end, start } = songLoop(sound.duration);
	const source = ctx.createBufferSource();
	source.buffer = sound;
	source.loop = true;
	source.loopStart = start;
	source.loopEnd = end;
	const level = ctx.createGain();
	level.gain.value = SONG_LEVEL;
	source.connect(level).connect(out);
	source.start(0, start);
	return () => {
		source.stop();
		source.disconnect();
		level.disconnect();
	};
}
