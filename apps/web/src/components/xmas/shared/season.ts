// Shared by the Christmas pages (/advent, /secret-santa): the night palette of
// the drawn scenes, a seeded random source that gives the same numbers on the
// server and in the browser, and UTC day helpers. Plain TypeScript (no React,
// no "use client"), so server pages and tests can import it.
//
// The palette is for drawings only. A drawn night scene looks the same in
// the light and the dark theme; everything around it uses the site's tokens.

export const XMAS = {
	/** Warm brown ink for things painted on a lit window. */
	emberInk: "#4a2c0b",
	/** The season's green, used sparingly (the tree, a wreath). */
	green: "#1f6b4c",
	greenLight: "#2f8a61",
	/** Far hills and the back row of roofs, one step lighter than the sky. */
	hill: "#16284f",
	hillFar: "#112143",
	/** Unlit glass. */
	ink: "#081022",
	moon: "#f4ecd2",
	/** The season's red, used sparingly (an awning, a bauble). */
	red: "#c2392f",
	/** Deep night blue: the ground of every scene. */
	sky: "#0c1a36",
	snow: "#eef3fb",
	snowShade: "#cdd9ec",
	star: "#dbe6ff",
	/** Window light. */
	warm: "#ffd166",
	warmDeep: "#f0a53a",
	warmPale: "#ffe7a8",
} as const;

const LEHMER_MODULUS = 2_147_483_647;
const LEHMER_MULTIPLIER = 48_271;

/**
 * Seeded random numbers in (0, 1): the Park-Miller generator. Whole-number
 * arithmetic that stays far below 2^53, so a scene laid out with it is
 * identical in Node, Bun and every browser: no hydration mismatch.
 */
export function seededRandom(seed: number): () => number {
	let state = (Math.abs(Math.floor(seed)) % (LEHMER_MODULUS - 1)) + 1;
	const next = () => {
		state = (state * LEHMER_MULTIPLIER) % LEHMER_MODULUS;
		return state / LEHMER_MODULUS;
	};
	// The first values of a small seed are small too: skip them.
	next();
	next();
	next();
	return next;
}

/** One decimal: short, stable SVG coordinates. */
export const round1 = (value: number): number => Math.round(value * 10) / 10;

const DAY_LABEL = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	timeZone: "UTC",
});

/** "12 December" for a UTC day `YYYY-MM-DD` (the same in every time zone). */
export const utcDayLabel = (day: string): string =>
	DAY_LABEL.format(Date.parse(`${day}T00:00:00.000Z`));

/** "1 to 25 December", or "20 November to 14 December" across two months. */
export function utcDayRange(first: string, last: string): string {
	const a = utcDayLabel(first);
	const b = utcDayLabel(last);
	const [dayA, monthA] = a.split(" ");
	const [, monthB] = b.split(" ");
	return monthA === monthB ? `${dayA} to ${b}` : `${a} to ${b}`;
}
