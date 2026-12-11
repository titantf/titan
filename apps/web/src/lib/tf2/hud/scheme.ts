// TF2's scheme as the board needs it: the catalogue defaults carry each
// panel's colour as "R G B A" and its font face, read from the game's own
// scheme files by the engine. This turns them into CSS and tells which
// colour the layout's text colour replaces.

import type { BuiltinFontId } from "@hype/tf-hud";
import { BUILTIN_FONTS } from "@hype/tf-hud";

const RGBA =
	/^\s*(?<red>\d+)\s+(?<green>\d+)\s+(?<blue>\d+)(?:\s+(?<alpha>\d+))?\s*$/u;
const MAX_CHANNEL = 255;

/** "235 226 202 255" as a CSS colour. */
export function rgbaColour(value: string | undefined): string | undefined {
	const match = value ? RGBA.exec(value) : null;
	if (!match) {
		return;
	}
	const [, r, g, b, a = "255"] = match;
	return `rgb(${r} ${g} ${b} / ${(Number(a) / MAX_CHANNEL).toFixed(3)})`;
}

/** The built in font of a scheme family, so a size change keeps the face. */
export function builtinOfFamily(family: string): BuiltinFontId | undefined {
	const lower = family.toLowerCase();
	return BUILTIN_FONTS.find((font) => font.family.toLowerCase() === lower)?.id;
}

/** TF2's TanLight, the scheme colour the layout's text colour replaces. */
const TAN_LIGHT = "tanlight";

export function isTanLight(fgcolor: string | undefined): boolean {
	return fgcolor?.toLowerCase() === TAN_LIGHT;
}

/** A vgui weight of 0 is the face's normal weight. */
export function cssWeight(weight: number | undefined): number {
	return weight && weight > 0 ? weight : 400;
}
