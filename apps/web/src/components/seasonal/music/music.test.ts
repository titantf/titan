import { describe, expect, test } from "bun:test";

import { arrange, chordBeats, readChords, readTune } from "./carol-score";
import { CAROLS } from "./carols";
import { songbook } from "./christmas";
import { musicWanted } from "./music-setting";
import { SONG_SECONDS, songLoop } from "./new-year-song";
import { mulberry32 } from "./rand";

describe("the carol songbook", () => {
	test("has the ten public-domain carols", () => {
		expect(CAROLS.map((c) => c.name)).toEqual([
			"Jingle Bells",
			"Deck the Halls",
			"We Wish You a Merry Christmas",
			"Silent Night",
			"Joy to the World",
			"O Christmas Tree",
			"The First Noel",
			"God Rest Ye Merry, Gentlemen",
			"Hark! The Herald Angels Sing",
			"Angels We Have Heard on High",
		]);
	});

	for (const carol of CAROLS) {
		test(`${carol.name}: every bar of the tune has its chords`, () => {
			const tune = readTune(carol);
			expect(tune.notes.length).toBeGreaterThan(0);
			expect(readChords(carol).length).toBe(tune.bars);
			for (const n of tune.notes) {
				expect(n.m).toBeGreaterThanOrEqual(43);
				expect(n.m).toBeLessThanOrEqual(84);
				expect(n.len).toBeGreaterThan(0);
			}
		});

		test(`${carol.name}: every note lands inside a bar`, () => {
			const score = arrange(carol);
			const notes = score.bars.flatMap((bar) => bar.notes);
			expect(notes.length).toBeGreaterThanOrEqual(readTune(carol).notes.length);
			for (const n of notes) {
				expect(n.at).toBeGreaterThanOrEqual(0);
				expect(n.at).toBeLessThan(carol.beats);
			}
			expect(score.bars[0]?.part).toBe("lead-in");
			expect(score.bars.at(-1)?.part).toBe("ending");
		});
	}

	test("Jingle Bells starts on the beat, a tone up in D", () => {
		const [jingle] = CAROLS;
		if (!jingle) {
			throw new Error("no carols");
		}
		const tune = readTune(jingle);
		expect(tune.upbeat).toBe(0);
		expect(tune.bars).toBe(32);
		// G, E D C in C, shifted up a tone to D major
		expect(tune.notes.slice(0, 4).map((n) => n.m)).toEqual([57, 66, 64, 62]);
	});

	test("two chords in a bar of three take two beats and one", () => {
		expect(chordBeats(2, 3)).toEqual([0, 2, 3]);
		expect(chordBeats(2, 4)).toEqual([0, 2, 4]);
		expect(chordBeats(4, 4)).toEqual([0, 1, 2, 3, 4]);
	});

	test("the medley plays every carol before any comes round again, never one twice in a row", () => {
		const next = songbook(mulberry32(7));
		const played = Array.from({ length: 50 }, () => next().carol.name);
		expect(new Set(played.slice(0, 10)).size).toBe(10);
		for (let i = 1; i < played.length; i += 1) {
			expect(played[i]).not.toBe(played[i - 1]);
		}
	});
});

describe("the New Year song's loop", () => {
	const samples = (n: number) => n / 44_100;

	test("is the whole sound where the browser cut the mp3's silence", () => {
		const { end, start } = songLoop(SONG_SECONDS);
		expect(start).toBe(0);
		expect(end).toBe(SONG_SECONDS);
	});

	test("skips the silence of a browser that leaves it in", () => {
		// 1,105 samples before the music and 731 after it
		const { end, start } = songLoop(SONG_SECONDS + samples(1836));
		expect(start).toBeCloseTo(samples(1105), 6);
		expect(end - start).toBeCloseTo(SONG_SECONDS, 6);
	});

	test("starts at once when only the silence at the end is left", () => {
		const { end, start } = songLoop(SONG_SECONDS + samples(731));
		expect(start).toBeCloseTo(0, 6);
		expect(end).toBeCloseTo(SONG_SECONDS, 6);
	});
});

describe("the music switch", () => {
	const calm = { quiet: false, reducedMotion: false };

	test("is on by default", () => {
		expect(musicWanted(null, calm)).toBe(true);
	});

	test("is off by default with the quiet look or reduced motion", () => {
		expect(musicWanted(null, { ...calm, quiet: true })).toBe(false);
		expect(musicWanted(null, { ...calm, reducedMotion: true })).toBe(false);
	});

	test("a saved choice wins", () => {
		expect(musicWanted("off", calm)).toBe(false);
		expect(musicWanted("on", { quiet: true, reducedMotion: true })).toBe(true);
	});
});

describe("the seeded generator", () => {
	test("one seed always plays the same way", () => {
		const a = mulberry32(42);
		const b = mulberry32(42);
		const runA = Array.from({ length: 5 }, a);
		expect(Array.from({ length: 5 }, b)).toEqual(runA);
		for (const x of runA) {
			expect(x).toBeGreaterThanOrEqual(0);
			expect(x).toBeLessThan(1);
		}
	});
});
