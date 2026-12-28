// Art pieces (#301): an artwork is a jigsaw of nine pieces. The pieces drop at
// the end of a round, they stack and can be traded and sold, and one of each
// makes the finished artwork, an Iconic item.
//
// THE one list: the artworks, who made them, the ids of their items and how
// often a piece drops. The items, the drops, the page and the texts read this.
// A new artwork is one entry here plus its pictures: apps/web
// scripts/item-art/cut-art-pieces.ts cuts them.
// Pure data and functions, no zod: item tiles and the page import it.
import { JIGSAW_PIECES } from "./art-jigsaw";
import { ART_PATH } from "./art-path";

export { ART_PATH } from "./art-path";

/** `StoreItem.type` of every piece. */
export const ART_PIECE_TYPE = "Art Piece";
/** `StoreItem.type` of a finished artwork. */
export const ARTWORK_TYPE = "Artwork";
export const ART_ITEM_TYPES = [ART_PIECE_TYPE, ARTWORK_TYPE] as const;

/** Pieces of every artwork. */
export const ART_PIECES_EACH = JIGSAW_PIECES.length;

/** XP the first time a player finishes an artwork, before their rebirth boost. */
export const ART_FINISH_XP = 10_000;

/**
 * How often a piece drops, on top of every other drop. A round counts by the
 * minutes the player was there for, so short and long rounds pay the same for
 * the same time; what a very long one is worth stops at `roundMinutesMax`.
 */
export const ART_DROPS = {
	/** A finished MvM mission that pays its bonus: 1 in this many. */
	mission: 3,
	/** Minutes of finished rounds for one piece, on average. */
	minutesPerPiece: 90,
	/** Most minutes one round counts for. */
	roundMinutesMax: 30,
} as const;

/** Where pieces come from, after "They drop" or "It drops". */
export const ART_SOURCE =
	"at the end of a round, more often the longer you played in it, and from finished MvM missions";

export interface Artwork {
	/** What is on it, for a screen reader. */
	alt: string;
	/** Who made it, as shown under it. */
	credit: string;
	/** Part of its pictures' names and of the API address. */
	id: string;
	/** `legacyId` of the finished item; its pieces have the nine after it. */
	legacyId: number;
	name: string;
}

/** In the order of the page. */
export const ARTWORKS: readonly Artwork[] = [
	{
		alt: "Mercenaries in odd hats before a wall of fire, with a pumpkin-headed skeleton, a green ghost and a giant eyeball around them",
		credit: "SFM by AstralFaif",
		id: "halloween",
		legacyId: 6200,
		name: "Halloween",
	},
	{
		alt: "A cinema full of mercenaries in 3D glasses and odd hats, one in a Santa hat in the middle",
		credit: "SFM by AstralFaif",
		id: "movie-night",
		legacyId: 6210,
		name: "Movie Night",
	},
	{
		alt: "A crowd of mercenaries on the street at night under a full moon, with a megaphone and a banjo",
		credit: "SFM by AstralFaif",
		id: "gravel-pit-night",
		legacyId: 6220,
		name: "Gravel Pit Night",
	},
];

export const artworkById = (id: string): Artwork | null =>
	ARTWORKS.find((artwork) => artwork.id === id) ?? null;

/** The item of piece `number` (from 1) of an artwork. */
export const pieceLegacyId = (artwork: Artwork, number: number): number =>
	artwork.legacyId + number;

/** The numbers of the pieces: 1 to 9. */
export const ART_PIECE_NUMBERS: readonly number[] = JIGSAW_PIECES.map(
	(_, index) => index + 1
);

/** Every piece of every artwork; one that drops is any of these, all alike. */
export const ART_PIECE_LEGACY_IDS: readonly number[] = ARTWORKS.flatMap(
	(artwork) => ART_PIECE_NUMBERS.map((n) => pieceLegacyId(artwork, n))
);

/** What an item is of an artwork: piece 1 to 9, or null for the finished one. */
export interface ArtItem {
	artwork: Artwork;
	piece: number | null;
}

/** The artwork of an item, or null when it is no art. */
export function artOfItem(legacyId: unknown): ArtItem | null {
	if (typeof legacyId !== "number") {
		return null;
	}
	for (const artwork of ARTWORKS) {
		const piece = legacyId - artwork.legacyId;
		if (piece >= 0 && piece <= ART_PIECES_EACH) {
			return { artwork, piece: piece === 0 ? null : piece };
		}
	}
	return null;
}

export const pieceName = (artwork: Artwork, number: number): string =>
	`Art Piece: ${artwork.name} ${number}/${ART_PIECES_EACH}`;
export const finishedName = (artwork: Artwork): string =>
	`Artwork: ${artwork.name}`;

/** The whole picture, 1440 x 810. */
export const artworkPicture = (artwork: Artwork): string =>
	`/art/jigsaws/${artwork.id}.webp`;
/** The item pictures: a piece, or the finished artwork in its frame. */
export const artItemPicture = (artwork: Artwork, piece?: number): string =>
	piece
		? `art/items/art-${artwork.id}-${piece}.webp`
		: `art/items/art-${artwork.id}.webp`;

/** Where the jigsaw of an artwork is on the page. */
export const artworkHref = (artwork: Artwork): string =>
	`${ART_PATH}#${artwork.id}`;

/** One piece on the page: how many copies the player has. */
export interface ArtPieceCount {
	/** All of them. */
	copies: number;
	/** The ones the finish button may use. */
	free: number;
	/** 1 to 9. */
	number: number;
}

/** One artwork of `GET /api/inventory/art`. */
export interface ArtProgress {
	/** How many times the player finished it. */
	finished: number;
	id: string;
	pieces: ArtPieceCount[];
}

export interface ArtState {
	artworks: ArtProgress[];
}

/** The answer of `POST /api/inventory/art/:artwork/finish`. */
export interface ArtFinishResult extends ArtProgress {
	/**
	 * The framed artwork: the player's own copy that the last finish made
	 * (#2058). `copyId` is null when a repeat finds that copy gone.
	 */
	item: { copyId: string | null; itemId: string };
	/** This press was a repeat: the artwork was already made, nothing changed. */
	repeated: boolean;
	/** XP the player got, with their rebirth boost. 0 after the first time. */
	xp: number;
}

/** Copies past the one in the picture. */
export const spareCopies = (piece: ArtPieceCount): number =>
	Math.max(0, piece.copies - 1);

/** One free copy of every piece: the artwork can be finished. */
export const canFinish = (pieces: readonly ArtPieceCount[]): boolean =>
	pieces.length === ART_PIECES_EACH && pieces.every(({ free }) => free > 0);
