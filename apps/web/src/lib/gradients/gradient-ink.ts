// Readable text on any gradient. The text of the gradient page spans the
// whole gradient on a phone, so the ink is chosen against the worst colour
// anywhere along it: every stop and the colours the browser blends between
// them (a blend can be darker than both ends: red to green passes through a
// dull olive). Black or white, whichever reads better; when neither reaches
// WCAG AA, a veil of the opposite colour goes behind the text, just thick
// enough that it does.

import { contrastRatio, MIN_CONTRAST, normalizeHex } from "../name-color";

type Rgb = [number, number, number];

/** AA with a margin for the browser's 8-bit rounding of blends. */
export const INK_TARGET = MIN_CONTRAST + 0.1;

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

/** Samples between two stops; a blend's darkest point is never missed by more than a hair. */
const STEPS = 24;
/** Veil opacity steps. */
const VEIL_STEP = 0.05;

const toRgb = (color: string): Rgb => {
	const hex = normalizeHex(color) ?? "#000000";
	return [
		Number.parseInt(hex.slice(1, 3), 16),
		Number.parseInt(hex.slice(3, 5), 16),
		Number.parseInt(hex.slice(5, 7), 16),
	];
};

const mix = (from: Rgb, to: Rgb, t: number): Rgb => [
	from[0] + (to[0] - from[0]) * t,
	from[1] + (to[1] - from[1]) * t,
	from[2] + (to[2] - from[2]) * t,
];

/** The colours along a gradient, blended in sRGB as CSS does by default. */
export function gradientSamples(colors: readonly string[]): Rgb[] {
	const stops = colors.map(toRgb);
	const [first] = stops;
	if (!first) {
		return [];
	}
	const samples: Rgb[] = [first];
	for (let i = 1; i < stops.length; i += 1) {
		const from = stops[i - 1] as Rgb;
		const to = stops[i] as Rgb;
		for (let step = 1; step <= STEPS; step += 1) {
			samples.push(mix(from, to, step / STEPS));
		}
	}
	return samples;
}

/** The lowest contrast of `ink` on any sample, under a veil of `veil` at `alpha`. */
function worstContrast(
	samples: Rgb[],
	ink: Rgb,
	veil: Rgb,
	alpha: number
): number {
	let worst = Number.POSITIVE_INFINITY;
	for (const sample of samples) {
		worst = Math.min(worst, contrastRatio(ink, mix(sample, veil, alpha)));
	}
	return worst;
}

/** How to write on a gradient. */
export interface GradientInk {
	/** Lowest contrast of the ink anywhere along the gradient, veil included. */
	readonly contrast: number;
	/** Text colour. */
	readonly ink: string;
	/** The opposite colour: filled buttons and the veil. */
	readonly paper: string;
	/** Opacity of the paper-coloured veil behind the text; 0 = none. */
	readonly veil: number;
	/** The veil as a CSS colour; undefined when there is none. */
	readonly veilColor: string | undefined;
}

const css = ([r, g, b]: Rgb, alpha?: number) =>
	alpha === undefined
		? `rgb(${r} ${g} ${b})`
		: `rgb(${r} ${g} ${b} / ${alpha})`;

export function gradientInk(colors: readonly string[]): GradientInk {
	const samples = gradientSamples(colors);
	const onBlack = worstContrast(samples, BLACK, WHITE, 0);
	const onWhite = worstContrast(samples, WHITE, BLACK, 0);
	const [ink, paper] = onBlack >= onWhite ? [BLACK, WHITE] : [WHITE, BLACK];
	let veil = 0;
	let contrast = Math.max(onBlack, onWhite);
	while (contrast < INK_TARGET && veil < 1) {
		veil = Math.min(1, Math.round((veil + VEIL_STEP) * 100) / 100);
		contrast = worstContrast(samples, ink, paper, veil);
	}
	return {
		contrast,
		ink: css(ink),
		paper: css(paper),
		veil,
		veilColor: veil > 0 ? css(paper, veil) : undefined,
	};
}
