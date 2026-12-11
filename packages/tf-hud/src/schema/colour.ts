// Colours travel as #rrggbb or #rrggbbaa in the layout (what a colour picker
// gives) and as "R G B A" in KeyValues files.

import { z } from "zod";

const HEX_COLOUR = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu;

export const hexColourSchema = z
	.string()
	.regex(HEX_COLOUR, "Use #rrggbb or #rrggbbaa");

export type HexColour = z.infer<typeof hexColourSchema>;

/** "#ebe2ca" to "235 226 202 255", the way scheme and .res files spell it. */
export function toVdfColour(hex: HexColour): string {
	const value = hex.slice(1);
	const channels = [0, 2, 4, 6].map((start) =>
		start < value.length
			? Number.parseInt(value.slice(start, start + 2), 16)
			: 255
	);
	return channels.join(" ");
}
