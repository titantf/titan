import type { ReactNode } from "react";

/**
 * One link chip: label, href and, for a file this site serves from
 * `public/`, the name the browser saves it as.
 */
export type DownloadLink = [label: string, href: string, file?: string];

/** A picture of a download, shown small and opened larger on click. */
export interface DownloadPreview {
	alt: string;
	height: number;
	/** A path under `public/`. */
	src: string;
	width: number;
}

export interface Download {
	description: string;
	/** Pack icon key (see @hype/ui pack-icon). */
	icon: string;
	/** How to install it, one step per entry, shown as a numbered list. */
	install?: ReactNode[];
	links: DownloadLink[];
	name: string;
	preview?: DownloadPreview;
	released?: string;
}

export interface DownloadSection {
	items: Download[];
	title: string;
}
