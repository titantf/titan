// The picture walls that replace the old mini-sites weare.titan.tf and
// history.titan.tf. These are the shapes the pages need; move them to
// `@hype/contracts` when the gallery route (or a static manifest) exists.

export type GallerySetId = "history" | "weare";

export interface GalleryImage {
	/** Average colour of the picture ("#3a4f6b"), shown until it has loaded. */
	color?: string;
	/** The file date on the old server (ISO, UTC). */
	date: string;
	height: number;
	/** Stable id: the file name of every stored version (`<id>.webp`). */
	id: string;
	/** The original file name. Steam screenshot names hold the time taken. */
	name: string;
	width: number;
}

export interface GallerySet {
	/** Date of the oldest picture (ISO). */
	from: string;
	id: GallerySetId;
	/** The pictures loaded so far, in any order. */
	images: GalleryImage[];
	/** Date of the newest picture (ISO). */
	to: string;
	/** Every picture of the set, loaded or not. */
	total: number;
	/** Pictures per year ("2021" → 1574), for the year filter. */
	years: Record<string, number>;
}

/** Stored widths of every picture (WebP), smallest first. */
export const GALLERY_WIDTHS = [480, 960, 1600] as const;
export type GalleryWidth = (typeof GALLERY_WIDTHS)[number];

export type GalleryOrder = "newest" | "oldest" | "shuffle";
