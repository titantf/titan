// Title gradients (#1343): one gradient look for worn titles, shared by the
// site (name-tags/worn-title.tsx, web titles.css) and the game (titan-hud's
// title over the head, include/titan/common/shimmer.inc), built on the
// per-letter engine of #1321.
//
// A gradient is 2 to 8 colour stops, looping back to the first, a period (the
// seconds of one loop) and a mode:
//   - "sweep": each letter its own colour along the gradient, the colours
//     moving left to right; the word spans half the loop.
//   - "pulse": the whole word one colour at a time, blending through the
//     stops.
//
// It travels as one short spec, "<mode> <period> <RRGGBB> <RRGGBB>...", for
// example "sweep 7 9EFFEF D1FFD6 FFF8AD": in a title item's `function` (where
// a plain "RRGGBB" is a solid colour), in the site's TitleRef and in the game
// snapshot (`profile.title.gradient`, stops lifted to read on black).
//
// The Titan+ title, each title of the day and each region owner have a preset,
// found by their registry key; any other title can carry its own spec.
// `blendTitleGradient` works out a full gradient from a few picked colours
// (OKLab, so the steps look even), for the item designer.
//
// Pure functions: web, native and the server import this file.
import { isPlayerRegion, type PlayerRegion } from "./player-regions";
import { liftForGame } from "./title-colour";
import { PLUS_TITLE_KEY } from "./title-keys";
import { type DailyTitleId, regionOfTitle } from "./titles-catalog";

export const TITLE_GRADIENT_MODES = ["sweep", "pulse"] as const;
export type TitleGradientMode = (typeof TITLE_GRADIENT_MODES)[number];

/** Fewest and most colour stops (the game keeps at most 8 per player). */
export const TITLE_GRADIENT_MIN_STOPS = 2;
export const TITLE_GRADIENT_MAX_STOPS = 8;
/** Shortest and longest loop, in seconds. */
export const TITLE_GRADIENT_MIN_PERIOD = 2;
export const TITLE_GRADIENT_MAX_PERIOD = 30;
/** The loop of a spec without its own: the Titan+ title's 7 s. */
export const TITLE_GRADIENT_DEFAULT_PERIOD = 7;

export interface TitleGradient {
	mode: TitleGradientMode;
	/** Seconds of one loop through every stop. */
	period: number;
	/** "RRGGBB", upper case, the loop closing back on the first. */
	stops: readonly string[];
}

const HEX = /^#?([0-9a-f]{6})$/i;
const SPACES = /\s+/;

const isMode = (value: string): value is TitleGradientMode =>
	(TITLE_GRADIENT_MODES as readonly string[]).includes(value);

/** A gradient made valid: known mode, 2-8 colours, the period in range. */
export function titleGradient(
	mode: TitleGradientMode,
	stops: readonly string[],
	period: number = TITLE_GRADIENT_DEFAULT_PERIOD
): TitleGradient | null {
	const colours: string[] = [];
	for (const stop of stops) {
		const hex = HEX.exec(stop.trim())?.[1];
		if (!hex) {
			return null;
		}
		colours.push(hex.toUpperCase());
	}
	if (
		!isMode(mode) ||
		colours.length < TITLE_GRADIENT_MIN_STOPS ||
		colours.length > TITLE_GRADIENT_MAX_STOPS ||
		!Number.isFinite(period)
	) {
		return null;
	}
	const clamped = Math.min(
		TITLE_GRADIENT_MAX_PERIOD,
		Math.max(TITLE_GRADIENT_MIN_PERIOD, period)
	);
	return { mode, period: Math.round(clamped * 10) / 10, stops: colours };
}

/** The gradient of a spec ("sweep 7 9EFFEF D1FFD6"), null when it is not one. */
export function parseTitleGradient(
	spec: string | null | undefined
): TitleGradient | null {
	const [mode = "", period = "", ...stops] = (spec ?? "").trim().split(SPACES);
	if (!isMode(mode)) {
		return null;
	}
	const seconds = Number(period);
	return Number.isFinite(seconds) && period !== ""
		? titleGradient(mode, stops, seconds)
		: null;
}

/** The spec of a gradient: "sweep 7 9EFFEF D1FFD6". */
export const formatTitleGradient = (gradient: TitleGradient): string =>
	[gradient.mode, String(gradient.period), ...gradient.stops].join(" ");

/** The same gradient for the game: every stop lifted to read on black. */
export const gameTitleGradient = (gradient: TitleGradient): TitleGradient => ({
	...gradient,
	stops: gradient.stops.map((stop) => liftForGame(stop) ?? stop),
});

/* --------------------------------- presets -------------------------------- */

/** The Titan+ title (#1256, #1321): the seven --titan-accent stops, swept in 7 s. */
export const TITAN_PLUS_GRADIENT: TitleGradient = {
	mode: "sweep",
	period: 7,
	stops: ["9EFFEF", "D1FFD6", "FFF8AD", "A3EDFF", "BDBDFF", "FFB8EB", "FFDDA3"],
};

/**
 * A gradient of its own for each title of the day (#1343, #1432), each with
 * its own pace, drawn from what the title is about: gift wrap, a hard hat's
 * yellow, the light outside the spawn doors through the day, wanted posters,
 * a cart on its rails, unusual hats, a critical hit's red and blue, confetti,
 * a Medic's heart. Every stop reads on black.
 */
export const DAILY_TITLE_GRADIENTS: Readonly<
	Record<DailyTitleId, TitleGradient>
> = {
	"arms-dealer": {
		mode: "sweep",
		period: 7,
		stops: ["B98CFF", "FF9BE8", "8CF0C8"],
	},
	"clock-puncher": {
		mode: "pulse",
		period: 9,
		stops: ["8FB8FF", "C9B8FF", "FFC7A8"],
	},
	"coin-shark": {
		mode: "pulse",
		period: 3,
		stops: ["FF6464", "FFF4A8", "6FB8FF"],
	},
	"contract-killer": {
		mode: "sweep",
		period: 6,
		stops: ["FF7A5C", "F4E2C8", "D99A5B"],
	},
	"crowd-pleaser": {
		mode: "sweep",
		period: 5,
		stops: ["FF7AB8", "FFC04D", "F6FF7A", "6BF0B0", "7FC8FF"],
	},
	"fast-learner": {
		mode: "sweep",
		period: 4,
		stops: ["FFD84A", "FFF6C2", "FF9F43"],
	},
	"gift-giver": {
		mode: "sweep",
		period: 6,
		stops: ["FF6F6F", "FFF1DC", "7FE08A", "FFD27A"],
	},
	"helping-hand": {
		mode: "pulse",
		period: 5,
		stops: ["FF7F8E", "FFE9EC", "FFC46B"],
	},
	"task-master": {
		mode: "sweep",
		period: 5,
		stops: ["6FC3FF", "E4F6FF", "4FE0E0"],
	},
};

const regionGradient = (...stops: string[]): TitleGradient => ({
	mode: "sweep",
	period: 8,
	stops,
});

/** Each region owner's own colours (#1432), the first being its tone. */
export const REGION_TITLE_GRADIENTS: Readonly<
	Record<PlayerRegion, TitleGradient>
> = {
	asia: regionGradient("FF8585", "FFD0D0", "FFC86B"),
	eu: regionGradient("74AEFF", "DCE9FF", "FFE27A"),
	mea: regionGradient("F0D264", "FFF5C9", "E8A95C"),
	na: regionGradient("B79BFF", "F0E6FF", "8FC7FF"),
	oce: regionGradient("FFAA4D", "FFE2B0", "FF8A7A"),
	sa: regionGradient("9BDD5C", "F3FF9E", "4FE0A0"),
	sea: regionGradient("35D6BE", "B8FFE9", "6FE3FF"),
};

/** Key prefix of a title of the day's item ("leaderboard.daily.gift-giver"). */
const DAILY_KEY_PREFIX = "leaderboard.daily.";
/** Key prefix of a region owner's item ("leaderboard.region.sea"). */
const REGION_KEY_PREFIX = "leaderboard.region.";

const dailyGradient = (id: string): TitleGradient | null =>
	Object.hasOwn(DAILY_TITLE_GRADIENTS, id)
		? DAILY_TITLE_GRADIENTS[id as DailyTitleId]
		: null;

/** The preset of a title's registry key, null when it has none. */
export function presetTitleGradient(
	key: string | null | undefined
): TitleGradient | null {
	if (key === PLUS_TITLE_KEY) {
		return TITAN_PLUS_GRADIENT;
	}
	if (key?.startsWith(DAILY_KEY_PREFIX)) {
		return dailyGradient(key.slice(DAILY_KEY_PREFIX.length));
	}
	if (key?.startsWith(REGION_KEY_PREFIX)) {
		const region = key.slice(REGION_KEY_PREFIX.length);
		return isPlayerRegion(region) ? REGION_TITLE_GRADIENTS[region] : null;
	}
	return null;
}

/**
 * The gradient of a title by its catalogue id ("gift-giver",
 * "region-owner:sea"), null for an id the catalogue does not know.
 */
export function catalogueTitleGradient(id: string): TitleGradient | null {
	const region = regionOfTitle(id);
	return region ? REGION_TITLE_GRADIENTS[region] : dailyGradient(id);
}

/**
 * The gradient a title shows: its key's preset, else its own spec (the
 * item's `function`, or a TitleRef's `gradient`). Null for a solid title.
 */
export const titleGradientOf = (title: {
	gradient?: string | null;
	key?: string | null;
}): TitleGradient | null =>
	presetTitleGradient(title.key) ?? parseTitleGradient(title.gradient);

/* ------------------------------- colour maths ------------------------------ */

type Rgb = [number, number, number];
type Lab = [number, number, number];

const toRgb = (hex: string): Rgb => [
	Number.parseInt(hex.slice(0, 2), 16),
	Number.parseInt(hex.slice(2, 4), 16),
	Number.parseInt(hex.slice(4, 6), 16),
];

const toHex = (rgb: Rgb): string =>
	rgb
		.map((c) =>
			Math.round(Math.min(255, Math.max(0, c)))
				.toString(16)
				.padStart(2, "0")
		)
		.join("")
		.toUpperCase();

const toLinear = (c: number): number => {
	const v = c / 255;
	return v <= 0.040_45 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

const fromLinear = (v: number): number =>
	255 * (v <= 0.003_130_8 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function toLab([r8, g8, b8]: Rgb): Lab {
	const r = toLinear(r8);
	const g = toLinear(g8);
	const b = toLinear(b8);
	const l = Math.cbrt(
		0.412_221_470_8 * r + 0.536_332_536_3 * g + 0.051_445_992_9 * b
	);
	const m = Math.cbrt(
		0.211_903_498_2 * r + 0.680_699_545_1 * g + 0.107_396_956_6 * b
	);
	const s = Math.cbrt(
		0.088_302_461_9 * r + 0.281_718_837_6 * g + 0.629_978_700_5 * b
	);
	return [
		0.210_454_255_3 * l + 0.793_617_785 * m - 0.004_072_046_8 * s,
		1.977_998_495_1 * l - 2.428_592_205 * m + 0.450_593_709_9 * s,
		0.025_904_037_1 * l + 0.782_771_766_2 * m - 0.808_675_766 * s,
	];
}

function fromLab([L, A, B]: Lab): Rgb {
	const l = (L + 0.396_337_777_4 * A + 0.215_803_757_3 * B) ** 3;
	const m = (L - 0.105_561_345_8 * A - 0.063_854_172_8 * B) ** 3;
	const s = (L - 0.089_484_177_5 * A - 1.291_485_548 * B) ** 3;
	return [
		fromLinear(4.076_741_662_1 * l - 3.307_711_591_3 * m + 0.230_969_929_2 * s),
		fromLinear(
			-1.268_438_004_6 * l + 2.609_757_401_1 * m - 0.341_319_396_5 * s
		),
		fromLinear(-0.004_196_086_3 * l - 0.703_418_614_7 * m + 1.707_614_701 * s),
	];
}

/** `from` to `to` at `part` (0..1), mixed in OKLab. Both "RRGGBB". */
export function mixTitleColours(
	from: string,
	to: string,
	part: number
): string {
	const a = toLab(toRgb(from));
	const b = toLab(toRgb(to));
	const t = Math.min(1, Math.max(0, part));
	return toHex(
		fromLab([
			a[0] + (b[0] - a[0]) * t,
			a[1] + (b[1] - a[1]) * t,
			a[2] + (b[2] - a[2]) * t,
		])
	);
}

/**
 * `count` colours worked out from a few picked ones (#1343, the item
 * designer's mythic name tags): evenly spaced along the loop through the
 * picks (closing back on the first, like every title gradient), mixed in
 * OKLab. One pick gives that colour `count` times. Picks that are not
 * "RRGGBB" are left out.
 */
export function blendTitleGradient(
	picks: readonly string[],
	count: number
): string[] {
	const colours = picks
		.map((pick) => HEX.exec(pick.trim())?.[1]?.toUpperCase())
		.filter((hex): hex is string => Boolean(hex));
	const n = Math.max(0, Math.floor(count));
	if (colours.length === 0 || n === 0) {
		return [];
	}
	const first = colours[0] as string;
	if (colours.length === 1) {
		return Array.from({ length: n }, () => first);
	}
	return Array.from({ length: n }, (_, i) => {
		const pos = (i / n) * colours.length;
		const index = Math.floor(pos);
		const from = colours[index % colours.length] as string;
		const to = colours[(index + 1) % colours.length] as string;
		return mixTitleColours(from, to, pos - index);
	});
}

/**
 * The colour of `gradient` at `time` seconds, `offset` (0 left .. 1 right)
 * across the word: the game's colour for a letter (shimmer.inc
 * Titan_GradientLetterColor), plain RGB steps between neighbouring stops.
 * A sweep's right edge shows what its left edge showed half a period before;
 * a pulse has one colour across the word.
 */
export function titleGradientColourAt(
	gradient: TitleGradient,
	time: number,
	offset = 0
): string {
	const spread = gradient.mode === "sweep" ? gradient.period / 2 : 0;
	const loops = (time - offset * spread) / gradient.period;
	const count = gradient.stops.length;
	const pos = (loops - Math.floor(loops)) * count;
	const index = Math.floor(pos) % count;
	const from = toRgb(gradient.stops[index] as string);
	const to = toRgb(gradient.stops[(index + 1) % count] as string);
	const part = pos - Math.floor(pos);
	return toHex([
		from[0] + (to[0] - from[0]) * part,
		from[1] + (to[1] - from[1]) * part,
		from[2] + (to[2] - from[2]) * part,
	]);
}

/**
 * The site's look of a gradient (web titles.css `.title-gradient`): the
 * strip, stops closing on the first so it tiles, and the loop, as custom
 * properties for the inline style, with the mode's class.
 */
export function titleGradientStyle(gradient: TitleGradient): {
	className: string;
	style: Record<string, string>;
} {
	const stops = [...gradient.stops, gradient.stops[0]].map((s) => `#${s}`);
	return {
		className: `title-gradient title-gradient--${gradient.mode}`,
		style: {
			"--title-gradient": `linear-gradient(90deg, ${stops.join(", ")})`,
			"--title-gradient-period": `${gradient.period}s`,
		},
	};
}
