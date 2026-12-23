import type { ItemPick } from "@hype/tf-stage";

/** What render-thanks-photo-page.ts puts on its window for the script. */
export interface Still {
	/** In the order of components/thanks/guests.ts; shares of the picture. */
	guests: { cls: string; tall: number; x: number; y: number }[];
}

export interface PhotoPage {
	/** Sets some guests cheering. */
	cheer: () => Promise<void>;
	failed?: string;
	gathered?: {
		/** What each guest wears, in the order of guests.ts. */
		looks: { cosmetics: ItemPick[]; team: string }[];
		missing: string[];
	};
	/** Draws everyone at this size (CSS pixels). */
	still: (width: number, height: number) => Still;
}
