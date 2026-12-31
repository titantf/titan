// The songs of the Slender Fortress bosses, for sf2-profile-keys.test.ts.
/** The own song of a boss without a loop in the file, and its length in seconds (#5306). */
export const SONGS = new Map([
	["slender/slendytubbie/bgm.mp3", 60.06],
	["slender/tposeheavy/theme.mp3", 130.09],
	["slender/ragesniper/theme.mp3", 180.69],
	["slender/memphis/music_nightmare.mp3", 228.57],
	["slender/handsome_jack/theme.mp3", 229.38],
	["slender/jhin/theme.mp3", 245.6],
	["slender/astolfobeanplushie/angelofdeath2.mp3", 285.62],
	["slender/lewis/music.mp3", 335.36],
]);

/** The own song of a boss whose file loops by itself. */
export const LOOPED_SONGS = new Set([
	"slender/snatcher/hyperloop.wav",
	"slender/snatcher/absoluteloop.wav",
	"slender/snatcher/snatcherloop.wav",
	"slender/kf2/fleshpound/king_fleshpound_theme.wav",
]);
