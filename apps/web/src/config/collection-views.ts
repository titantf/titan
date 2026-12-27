/** The two looks at a collection: the slotted book, and what is owned now. */
export type CollectionView = "book" | "checklist";

const baseHref = (owner?: string): string =>
	owner ? `/collection/${encodeURIComponent(owner)}` : "/collection";

/**
 * Where one view of a collection lives (#1637): the book at the collection
 * itself, the checklist on a page below it. `owner` is a player's id; without
 * one it is the viewer's own.
 */
export function collectionHref(view: CollectionView, owner?: string): string {
	const base = baseHref(owner);
	return view === "checklist" ? `${base}/checklist` : base;
}

/** The pet book (#2592): the viewer's own, or the one of `owner`. */
export const petBookHref = (owner?: string): string =>
	`${baseHref(owner)}/pets`;
