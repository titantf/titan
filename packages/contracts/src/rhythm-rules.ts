// The rules of Hold the Beat (#210): the clock of a round, what a key press is
// worth and what a score pays. No imports: the server scores and pays with
// them, the page shows each hit with the same code while the round runs.
//
// All times of a round are whole milliseconds since the server opened it, so
// the first note comes after RHYTHM_LEAD_MS.

export const RHYTHM_LANES = 4;
/** The keys of the lanes; the arrow keys and a tap do the same. */
export const RHYTHM_KEYS = ["D", "F", "J", "K"] as const;

/** A hit this near to its note is Perfect, then Good, then it is no hit. */
export const RHYTHM_PERFECT_MS = 45;
export const RHYTHM_GOOD_MS = 90;

/** Before the first note: the page loads the sounds and counts in. */
export const RHYTHM_LEAD_MS = 4000;
/** The notes come in this time. */
export const RHYTHM_SONG_MS = 40_000;
/** The last note can still be hit until here; no result is taken before it. */
export const RHYTHM_ROUND_MS = RHYTHM_LEAD_MS + RHYTHM_SONG_MS + 500;
/**
 * A result has this long to arrive, so a restart of the server does not cost a
 * round. After it the round is lost.
 */
export const RHYTHM_GRACE_MS = 45_000;

/** Two notes in one lane are never nearer than this, so a press has one note. */
export const RHYTHM_LANE_GAP_MS = 2 * RHYTHM_GOOD_MS + 20;
/** Presses the server reads. So many score nothing, whatever they hit. */
export const RHYTHM_MAX_PRESSES = 600;

/** Lucky Coins for a round: the limits of the scrap tables. */
export const RHYTHM_MIN_COINS = 1;
export const RHYTHM_MAX_COINS = 50;
/** Rounds a day (UTC) that can pay more than the stake. */
export const RHYTHM_PAYING_ROUNDS = 10;

/** What a score pays, in percent of the stake; scores count in thousandths. */
export const RHYTHM_PAYS = [
	{ percent: 150, score: 970 },
	{ percent: 125, score: 900 },
	{ percent: 100, score: 800 },
	{ percent: 50, score: 600 },
] as const;

/**
 * No person keeps this timing: this share of all hits lies within so many
 * milliseconds of the player's own usual offset. Even the best players of
 * rhythm games spread further. A steady delay of the sound does not count,
 * because it moves every hit by the same time.
 */
export const RHYTHM_EXACT_SHARE = 0.8;
export const RHYTHM_EXACT_MS = 4;
/** With fewer hits a small spread says nothing. */
export const RHYTHM_EXACT_HITS = 30;

export interface RhythmNote {
	at: number;
	/** 0 to 3, left to right. */
	lane: number;
}

/** A key press; the same two numbers as a note. */
export type RhythmPress = RhythmNote;

export type RhythmGrade = "good" | "missed" | "perfect";

export interface RhythmHit {
	/** Position of the note in the round. */
	index: number;
	/** Milliseconds too late, or too early below 0. */
	offset: number;
}

export const rhythmGrade = (offset: number): RhythmGrade => {
	const off = Math.abs(offset);
	if (off <= RHYTHM_PERFECT_MS) {
		return "perfect";
	}
	return off <= RHYTHM_GOOD_MS ? "good" : "missed";
};

/** Notes in their order, the left lane first. */
export const byRhythmTime = (a: RhythmNote, b: RhythmNote): number =>
	a.at - b.at || a.lane - b.lane;

/**
 * Gives each press its note: the first one of the lane that nobody hit yet and
 * that is near enough. Presses go in by time. A press without a note is null.
 */
export function rhythmMatcher(notes: readonly RhythmNote[]) {
	const lanes = Array.from({ length: RHYTHM_LANES }, (_, lane) =>
		notes.flatMap((note, index) =>
			note.lane === lane ? [{ at: note.at, index }] : []
		)
	);
	const next = lanes.map(() => 0);
	return (press: RhythmPress): RhythmHit | null => {
		const lane = lanes[press.lane] ?? [];
		let at = next[press.lane] ?? 0;
		while (
			(lane[at]?.at ?? Number.POSITIVE_INFINITY) <
			press.at - RHYTHM_GOOD_MS
		) {
			at += 1;
		}
		const note = lane[at];
		const hit = note !== undefined && note.at <= press.at + RHYTHM_GOOD_MS;
		next[press.lane] = hit ? at + 1 : at;
		return hit ? { index: note.index, offset: press.at - note.at } : null;
	};
}

export interface RhythmCounts {
	/** Presses that hit no note. */
	extra: number;
	good: number;
	missed: number;
	perfect: number;
}

/**
 * The score in thousandths. A Perfect counts one note, a Good half of one; a
 * press that hits nothing takes a quarter, so hitting every key all the time
 * does not help.
 */
export function rhythmScore({
	extra,
	good,
	missed,
	perfect,
}: RhythmCounts): number {
	const notes = good + missed + perfect;
	if (notes === 0) {
		return 0;
	}
	const quarters = Math.max(0, 4 * perfect + 2 * good - extra);
	return Math.floor((1000 * quarters) / (4 * notes));
}

const middle = (sorted: readonly number[]): number =>
	sorted[Math.floor(sorted.length / 2)] ?? 0;
const ascending = (a: number, b: number) => a - b;

/**
 * How far most hits lie from the player's own usual offset, in milliseconds;
 * null with too few hits.
 */
export function rhythmSpread(offsets: readonly number[]): number | null {
	if (offsets.length < RHYTHM_EXACT_HITS) {
		return null;
	}
	const usual = middle([...offsets].sort(ascending));
	const away = offsets
		.map((offset) => Math.abs(offset - usual))
		.sort(ascending);
	return away[Math.ceil(RHYTHM_EXACT_SHARE * away.length) - 1] ?? null;
}

export interface RhythmResult extends RhythmCounts {
	/** For each note how far off its hit was; null when it was missed. */
	offsets: (number | null)[];
	score: number;
	spread: number | null;
	/** Timing no person can hold: the round pays the stake back at most. */
	tooExact: boolean;
}

/** The result of a round, from the notes and every key press. */
export function scoreRhythm(
	notes: readonly RhythmNote[],
	presses: readonly RhythmPress[]
): RhythmResult {
	const match = rhythmMatcher(notes);
	const offsets: (number | null)[] = notes.map(() => null);
	let extra = 0;
	for (const press of [...presses].sort(byRhythmTime)) {
		const hit = match(press);
		if (hit) {
			offsets[hit.index] = hit.offset;
		} else {
			extra += 1;
		}
	}
	const hits = offsets.filter((offset) => offset !== null);
	const perfect = hits.filter(
		(offset) => rhythmGrade(offset) === "perfect"
	).length;
	const counts = {
		extra,
		good: hits.length - perfect,
		missed: notes.length - hits.length,
		perfect,
	};
	const spread = rhythmSpread(hits);
	return {
		...counts,
		offsets,
		score: rhythmScore(counts),
		spread,
		tooExact: spread !== null && spread <= RHYTHM_EXACT_MS,
	};
}

/** Percent of the stake for a score. */
export const rhythmPercent = (score: number): number =>
	RHYTHM_PAYS.find((step) => score >= step.score)?.percent ?? 0;

/** Lucky Coins paid; with `atMostStake` there is no profit. */
export function rhythmPayout(
	coins: number,
	score: number,
	atMostStake: boolean
): number {
	const full = Math.floor((coins * rhythmPercent(score)) / 100);
	return atMostStake ? Math.min(full, coins) : full;
}
