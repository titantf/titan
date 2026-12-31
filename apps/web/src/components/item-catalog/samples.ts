// Layout samples for the item catalog's loading screen (Skullet measures
// them; they are never shown). Lengths match typical rows so the skeleton
// stands where the real grid lands.
import type {
	CatalogPage,
	CatalogRow,
} from "@hype/contracts/item-catalog-schemas";

import { DEFAULT_LIST_STATE } from "./url-state";

const row = (n: number, name: string, type: string): CatalogRow => ({
	currency: "credits",
	description: "A sample description of about one line of text.",
	effect: null,
	featured: false,
	giftable: true,
	id: `sample-${n}`,
	image: "",
	legacyId: n,
	levelRange: { max: 100, min: 1 },
	market: { listed: 2, lowest: 1250 },
	marketable: true,
	name,
	parentId: null,
	previewable: false,
	price: 500,
	quality: "Unique",
	retired: false,
	sale: 0,
	salePrice: 500,
	season: null,
	set: null,
	slug: `sample-${n}`,
	soldIn: "shop",
	sources: ["shop", "drop"],
	status: "now",
	tradable: true,
	type,
	typeExplanation: null,
});

const ROWS: CatalogRow[] = [
	row(1, "Sample item name", "Hat"),
	row(2, "Longer sample item name", "Trail"),
	row(3, "Sample item", "Chat Dye"),
	row(4, "Sample item name here", "Name Tag"),
	row(5, "Sample name", "Death Cry"),
	row(6, "Another sample item", "Chest"),
];

/** One screen of the grid: Skullet measures every word before it paints. */
export const SAMPLE_CATALOG_PAGE: CatalogPage = {
	facets: {
		qualities: ["Unique", "Strange"],
		seasons: ["Winter 2018"],
		types: ["Hat", "Trail"],
	},
	items: ROWS,
	limit: 48,
	page: 1,
	pages: 4,
	total: 180,
};

export const SAMPLE_CATALOG_STATE = DEFAULT_LIST_STATE;
