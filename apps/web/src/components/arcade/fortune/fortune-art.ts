/**
 * Fort Fortune art: where every picture lives and how each map's scene is
 * laid out. All of it comes from the TF2 game files (see ART-CREDITS.md):
 * the landmarks are rendered from each map's own models, the skies are the
 * map's skybox, the ground its own ground texture.
 *
 * Each landmark's place (x, y, the foot of its picture), its width on the
 * scene and the shape of its picture live here, with the art they fit; the
 * catalog only names the landmarks. Every landmark has three pictures:
 * built, plan (the blueprint before it is built) and hit (scorched).
 */
import type { FortuneSymbol } from "@hype/contracts/fortune-catalog";

const ROOT = "/arcade/fortune";

/** Width over height of the scene every map is laid out on. */
export const FORTUNE_SCENE_RATIO = 1000 / 760;

/** Share of the scene's height above the horizon. */
export const FORTUNE_HORIZON = 0.24;

export interface FortunePieceArt {
	/** Height over width of the picture. */
	ratio: number;
	/** Width on the scene, percent of the scene's width. */
	w: number;
	/** Where its foot stands, percent of the scene's width and height. */
	x: number;
	y: number;
}

export interface FortuneDecorArt extends FortunePieceArt {
	id: string;
}

export interface FortuneSceneArt {
	/** Decor that is never built (Badwater's cart). */
	decor: readonly FortuneDecorArt[];
	/** The ground's own colour, under its texture. */
	ground: string;
	/** The sky at the horizon. */
	haze: string;
	pieces: Readonly<Record<string, FortunePieceArt>>;
	/** The sky at the top. */
	sky: string;
}

const piece = (
	w: number,
	width: number,
	height: number,
	x: number,
	y: number
): FortunePieceArt => ({
	ratio: height / width,
	w,
	x,
	y,
});

const SCENES: Readonly<Record<string, FortuneSceneArt>> = {
	"2fort": {
		decor: [],
		ground: "#8a7a4a",
		haze: "#aaccda",
		pieces: {
			bridge: piece(25, 960, 572, 50, 33),
			"blu-fort": piece(37, 960, 656, 80, 40),
			"intel-room": piece(27, 960, 603, 70, 75),
			"red-fort": piece(36, 960, 795, 20, 40),
			sewers: piece(34, 960, 644, 30, 74),
		},
		sky: "#6494bb",
	},
	badwater: {
		decor: [{ ...piece(8, 695, 703, 12, 86), id: "cart" }],
		ground: "#a8674a",
		haze: "#d8d0ca",
		pieces: {
			attic: piece(31, 960, 664, 82, 38),
			bunker: piece(30, 960, 705, 32, 74),
			pit: piece(29, 960, 630, 70, 74),
			roof: piece(31, 960, 679, 18, 38),
			silos: piece(28, 960, 806, 50, 34),
		},
		sky: "#8e9cc9",
	},
	granary: {
		decor: [],
		ground: "#c49a52",
		haze: "#e0d9c1",
		pieces: {
			"blu-house": piece(31, 960, 610, 69, 74),
			"blu-hq": piece(31, 869, 603, 83, 38),
			"middle-point": piece(30, 960, 814, 50, 37),
			"red-house": piece(31, 960, 630, 31, 74),
			"red-hq": piece(29, 936, 545, 17, 38),
		},
		sky: "#ccccc1",
	},
	gravelpit: {
		decor: [],
		ground: "#8d7656",
		haze: "#8a8080",
		pieces: {
			"laser-tower": piece(36, 960, 543, 50, 34),
			radar: piece(28, 951, 720, 18, 38),
			"radio-tower": piece(30, 960, 713, 31, 74),
			"red-base": piece(30, 960, 795, 83, 38),
			siding: piece(34, 960, 535, 70, 76),
		},
		sky: "#665f66",
	},
	well: {
		decor: [],
		ground: "#6f7442",
		haze: "#b99b83",
		pieces: {
			"blu-rocket-room": piece(29, 925, 926, 83, 40),
			"blu-yard": piece(32, 923, 665, 69, 74),
			railway: piece(31, 960, 632, 50, 36),
			"red-rocket-room": piece(29, 926, 927, 17, 40),
			"red-yard": piece(33, 960, 670, 31, 74),
		},
		sky: "#595a89",
	},
};

/** The scene of a map, or null for a map whose art is not drawn yet. */
export const fortuneSceneArt = (mapId: string): FortuneSceneArt | null =>
	SCENES[mapId] ?? null;

export type FortunePieceLook = "built" | "hit" | "plan";

export const fortunePieceSrc = (
	mapId: string,
	id: string,
	look: FortunePieceLook
): string =>
	`${ROOT}/maps/${mapId}/${id}${look === "built" ? "" : `-${look}`}.webp`;

export const fortuneSkySrc = (mapId: string) => `${ROOT}/sky/${mapId}.webp`;
export const fortuneGroundSrc = (mapId: string) =>
	`${ROOT}/ground/${mapId}.webp`;
export const fortuneSymbolSrc = (symbol: FortuneSymbol) =>
	`${ROOT}/symbols/${symbol}.webp`;
export const fortuneFxSrc = (
	name: "embers" | "explosion-8x8" | "puff" | "sapper" | "smoke-8x1" | "toolbox"
) => `${ROOT}/fx/${name}.webp`;
export const FORTUNE_CRATE_SRC = `${ROOT}/crate.webp`;
