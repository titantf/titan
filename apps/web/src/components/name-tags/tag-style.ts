// How a name tag is painted on the site: in its own legacy colours, the same
// hex values the game draws (`runsOfTag`: "Black Knight" is a blue fade into
// white). Unlike a Titan+ name colour, a tag colour is never shifted to make
// it readable, as that is what made tags look wrong. Where a theme cannot
// carry the colours (a white tag on the light theme, a near black tag on the
// dark one), the tag sits on a small fill in TF2's own chat colours: the dark
// of the game's chat box, or its cream text colour. Only a tag whose colours
// fail on every fill gets its weakest runs nudged, as little as reads.

import type { ColourRun } from "@hype/contracts/colour-codes";
import { runsOfTag } from "@hype/contracts/name-tags";
import type { Rgb } from "@/lib/contrast";
import {
	BLACK,
	contrastRatio,
	shiftToContrast,
	toRgb,
	WHITE,
} from "@/lib/contrast";
import { normalizeHex } from "@/lib/name-color";
import type { NameTag } from "./types";

/** Worst-case surfaces of each theme (same as `readableColor`). */
const LIGHT_SURFACE: Rgb = [245, 245, 245];
const DARK_SURFACE: Rgb = [31, 31, 31];

/** TF2's chat box (components/name-tags/tf2-chat.tsx). */
export const TAG_FILL_DARK = "#27231f";
/** TF2's chat text cream. */
export const TAG_FILL_CREAM = "#fbeccb";

const FILLS = [TAG_FILL_DARK, TAG_FILL_CREAM] as const;

/**
 * A tag reads at 3:1 (WCAG large text and UI parts). It is a label beside
 * the name, which keeps its own AA colour, and 4.5:1 would repaint most
 * legacy tags (Black Knight blue is 4:1 on the dark theme).
 */
export const TAG_MIN_CONTRAST = 3;

/** One theme's paint: a fill (null: none) and a colour per run (null: inherit). */
export interface TagPaint {
	colors: (string | null)[];
	fill: string | null;
}

export interface TagStyle {
	dark: TagPaint;
	light: TagPaint;
	runs: { color: string | null; text: string }[];
}

const worstOn = (colors: string[], surface: string | Rgb) =>
	Math.min(...colors.map((c) => contrastRatio(c, surface)));

function paintOn(colors: (string | null)[], surface: Rgb): TagPaint {
	const real = colors.filter((c): c is string => c !== null);
	if (real.length === 0 || worstOn(real, surface) >= TAG_MIN_CONTRAST) {
		return { colors, fill: null };
	}
	let fill: string = FILLS[0];
	for (const candidate of FILLS) {
		if (worstOn(real, candidate) > worstOn(real, fill)) {
			fill = candidate;
		}
	}
	const toward = fill === TAG_FILL_DARK ? WHITE : BLACK;
	return {
		colors: colors.map((c) =>
			c ? shiftToContrast(toRgb(c), toRgb(fill), toward, TAG_MIN_CONTRAST) : c
		),
		fill,
	};
}

/** The tag's runs with the paint of each theme. */
export const tagStyle = (tag: NameTag): TagStyle => runsStyle(runsOfTag(tag));

/**
 * Any coloured runs (`colourRuns`, @hype/contracts/colour-codes) with the
 * paint of each theme. A run without a colour inherits the text colour.
 */
export function runsStyle(source: ColourRun[]): TagStyle {
	const runs = source.map((run) => ({
		color: normalizeHex(run.color),
		text: run.text,
	}));
	const colors = runs.map((run) => run.color);
	return {
		dark: paintOn(colors, DARK_SURFACE),
		light: paintOn(colors, LIGHT_SURFACE),
		runs,
	};
}

/** One CSS colour for both themes (`light-dark()` follows `color-scheme`). */
export function themed(light: string | null, dark: string | null) {
	if (light === dark) {
		return light ?? undefined;
	}
	return `light-dark(${light ?? "transparent"}, ${dark ?? "transparent"})`;
}
