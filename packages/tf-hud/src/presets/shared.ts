// Pieces the presets share: TF2's own fonts and short placement builders.

import type { AxisAlign, AxisPos } from "../coords/coords";
import type { HudLayoutInput } from "../schema/layout";

const anchored =
	(align: AxisAlign) =>
	(offset: number): AxisPos => ({ align, offset });

export const at = anchored("start");
export const fromCentre = anchored("center");
export const fromEnd = anchored("end");

/** TF2's number and text fonts, which every install has. */
export const TF2_FONTS: NonNullable<HudLayoutInput["fonts"]> = [
	{ builtin: "tf2build", id: "build", kind: "builtin" },
	{ builtin: "tf2secondary", id: "secondary", kind: "builtin" },
	{ builtin: "verdana", id: "verdana", kind: "builtin" },
];

/** Damage numbers in the yellow most players switch to, a little bigger. */
export const YELLOW_DAMAGE = {
	settings: {
		bigFont: { font: "build", size: 26, weight: 700 },
		damage: "#ffe14d",
		font: { font: "build", size: 20, weight: 700 },
	},
};

export const RED_HITMARKER = { colour: "#ff4646", settings: { glyph: "x" } };
