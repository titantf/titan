import { PETDEX_PATH } from "@hype/contracts/pets/picture";

/** The two looks at a collection: the slotted book, and what is owned now. */
export type CollectionView = "book" | "checklist";

/** What the Collection tab of a profile shows: a view, or a book of its own. */
export type CollectionPage = CollectionView | "mvm" | "pets";

/** The pages of a player's collection in order (#3638), with their titles. */
export const COLLECTION_PAGES: readonly {
	id: CollectionPage;
	/** Its name in the switch on the Collection tab. */
	tab: string;
	title: string;
}[] = [
	{ id: "book", tab: "Book", title: "Collection" },
	{ id: "checklist", tab: "Checklist", title: "Collection Checklist" },
	{ id: "pets", tab: "Pets", title: "Pet Book" },
	{ id: "mvm", tab: "MvM", title: "MvM Book" },
];

export const collectionTitle = (page: CollectionPage): string =>
	COLLECTION_PAGES.find(({ id }) => id === page)?.title ?? "Collection";

/** A player's collection is a tab of their profile (#3638). */
const baseHref = (owner?: string): string =>
	owner ? `/u/${encodeURIComponent(owner)}/collection` : "/collection";

/**
 * Where one view of a collection lives (#1637): the book at the collection
 * itself, the checklist on a page below it. `owner` is a player's id; without
 * one it is the viewer's own.
 */
export function collectionHref(view: CollectionView, owner?: string): string {
	const base = baseHref(owner);
	return view === "checklist" ? `${base}/checklist` : base;
}

/** The pet book (#2592) of `owner`; the viewer's own is the Petdex (#3608). */
export const petBookHref = (owner?: string): string =>
	owner ? `${baseHref(owner)}/pets` : PETDEX_PATH;

/**
 * The MvM Book (#4074) of `owner`. The viewer's own has a short address of its
 * own, which stays when the MvM records join it there (#4160).
 */
export const mvmBookHref = (owner?: string): string =>
	owner ? `${baseHref(owner)}/mvm` : "/missions";

export function collectionPageHref(
	page: CollectionPage,
	owner?: string
): string {
	if (page === "pets") {
		return petBookHref(owner);
	}
	return page === "mvm" ? mvmBookHref(owner) : collectionHref(page, owner);
}

/** Which one an address below a profile is on: `/u/<id>/collection/pets`. */
export function collectionPageOf(pathname: string): CollectionPage {
	const [, , , , below] = pathname.split("/");
	return COLLECTION_PAGES.find(({ id }) => id === below)?.id ?? "book";
}
