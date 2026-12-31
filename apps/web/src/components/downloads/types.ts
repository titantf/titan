import type { ReactNode } from "react";

/**
 * One link chip: label, href and, for a file this site serves from
 * `public/`, the name the browser saves it as.
 */
export type DownloadLink = [label: string, href: string, file?: string];

/**
 * A real picture of a download (a screenshot, the menu art it installs, the
 * spray itself): a tile in the card's collage that opens the image viewer.
 */
export interface DownloadPicture {
	alt: string;
	/** Short name on the tile and in the viewer, when the picture needs one. */
	caption?: string;
	/** Show the whole picture, not a crop (the spray). */
	contain?: boolean;
	/**
	 * A picture with words in it, on one flat colour: a tile fills with that
	 * colour and never cuts the words, whatever its shape.
	 */
	ground?: {
		color: string;
		/** The words stand in the middle, with wide empty sides a tile may cut. */
		middle?: boolean;
	};
	height: number;
	/** The full picture, a path under `public/`. */
	src: string;
	/** The tile's smaller copy (else `src`). */
	thumb?: string;
	width: number;
}

export interface Download {
	/** Pictures for the card's collage, the first one largest. */
	art?: DownloadPicture[];
	/**
	 * How the collage sits: `banner` across the top of the card (default),
	 * `stack` a banner of wide strips one above the other, `side` a small
	 * square beside the install steps.
	 */
	artLayout?: "banner" | "side" | "stack";
	description: string;
	/** Pack icon key (see @hype/ui pack-icon). */
	icon: string;
	/** How to install it, one step per entry, shown as a numbered list. */
	install?: ReactNode[];
	links: DownloadLink[];
	name: string;
	released?: string;
}

export interface DownloadSection {
	items: Download[];
	title: string;
}
