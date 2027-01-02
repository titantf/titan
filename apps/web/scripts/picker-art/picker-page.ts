import type { TeamId } from "@hype/tf-stage";

/** The files of one team, each a webp in base64. */
export interface StyleSheets {
	/** White where it is painted, and below that where the paint goes. Null for
	 * an item paint does nothing to. */
	paint: string | null;
	plain: string;
}

export interface StylesDrawn {
	/** Null when BLU looks as RED does. */
	blu: StyleSheets | null;
	red: StyleSheets;
	/** Two of its styles can be told apart. */
	tell: boolean;
}

interface Picture {
	height: number;
	quality: number;
	width: number;
}

/** What render-picker-art-page.ts puts on its window for the script. */
export interface PickerPage {
	/** A pair of footprints burning; null when it draws nothing. */
	footprints: (
		wanted: Picture & {
			/** 0xRRGGBB; null for the fire in its own colours. */
			colour: number | null;
			/** The number of the effect (tools/tf-assets/spell_fx.py). */
			effect: number;
		}
	) => Promise<string | null>;
	ready?: boolean;
	/** An item in each of its styles, side by side. */
	styles: (
		wanted: Picture & {
			/** The model of each style, from the first. */
			models: readonly string[];
			painted: boolean;
		}
	) => Promise<StylesDrawn>;
}

export const TEAMS: readonly TeamId[] = ["red", "blu"];
