/**
 * A player's sidebar layout: the order of the items in each section and the
 * ones they hid, per surface (the titan.tf sidebar, the launcher's, and the
 * widgets of titan.tf's home page right panel, "home"). Saved on
 * the account so a signed-in player gets the same sidebar on every device;
 * signed out, each client keeps it locally in the same shape.
 *
 *   GET  /api/me/nav-layout            → NavLayouts (null = default)
 *   PUT  /api/me/nav-layout/:surface   body NavLayout → the saved NavLayout
 *
 * The server does not know the item ids of either sidebar: it checks the
 * shape and the sizes below and keeps every id it is sent, so a newer client's
 * items survive an older one's save. Clients merge a saved layout with their
 * own items (./nav-layout-merge): an item missing from the saved order goes to
 * its default spot, an unknown id is kept but not shown.
 *
 * Back to the default is a save with no sections. It keeps its time, so an
 * older layout on another device cannot win over the reset.
 *
 * No zod here: the site's shell loads this file. The checks of what comes in
 * are ./nav-layout-schema.
 */
export const NAV_SURFACES = ["web", "launcher", "home"] as const;
export type NavSurface = (typeof NAV_SURFACES)[number];

export const NAV_LAYOUT_PATH = "/api/me/nav-layout";

/** `/api/me/nav-layout/<surface>`. */
export const navLayoutPath = (surface: NavSurface) =>
	`${NAV_LAYOUT_PATH}/${surface}`;

export const NAV_LAYOUT_LIMITS = {
	/** Saves one account may make in an hour. */
	writesPerHour: 240,
	/** Reads one account may make in a minute: every page load is one, as with the other reads of the page frame. */
	readsPerMinute: 120,
	/** Longest section or item id. */
	idLength: 64,
	/** Ids in one section's `order`, and in its `hidden`. */
	idsPerSection: 64,
	/** Sections in one layout. */
	sections: 64,
} as const;

/** Section and item ids: a letter or digit, then letters, digits and `._:/-`. */
export const NAV_LAYOUT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;

export interface NavLayoutSection {
	/** Item ids the player hid. */
	hidden: string[];
	/** The section, e.g. `main`. */
	id: string;
	/** Item ids in the player's order. Items not listed go to their default spot. */
	order: string[];
}

export interface NavLayout {
	sections: NavLayoutSection[];
	/** ISO time of the save. The server sets it when it stores the layout. */
	updatedAt: string;
	version: 1;
}

/** `GET /api/me/nav-layout`: each surface's saved layout, null while default. */
export interface NavLayouts {
	/** The home page right panel's widgets (apps/web/src/lib/home-widgets). */
	home: NavLayout | null;
	launcher: NavLayout | null;
	web: NavLayout | null;
}
