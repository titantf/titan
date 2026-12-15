/**
 * A player's sidebar layout: the order of the items in each section and the
 * ones they hid, per surface (the titan.tf sidebar, the launcher's). Saved on
 * the account so a signed-in player gets the same sidebar on every device;
 * signed out, each client keeps it locally in the same shape.
 *
 *   GET     /api/me/nav-layout            → NavLayouts (null = default)
 *   PUT     /api/me/nav-layout/:surface   body NavLayout → the saved NavLayout
 *   DELETE  /api/me/nav-layout/:surface   reset to default → NavLayoutRemoved
 *
 * The server does not know the item ids of either sidebar: it checks the
 * shape and the sizes below and keeps every id it is sent, so a newer client's
 * items survive an older one's save. Clients merge a saved layout with their
 * own items (./nav-layout-merge): an item missing from the saved order goes to
 * its default spot, an unknown id is kept but not shown.
 */
import { z } from "zod";

export const NAV_SURFACES = ["web", "launcher"] as const;
export type NavSurface = (typeof NAV_SURFACES)[number];

export const NAV_LAYOUT_PATH = "/api/me/nav-layout";

/** `/api/me/nav-layout/<surface>`. */
export const navLayoutPath = (surface: NavSurface) =>
	`${NAV_LAYOUT_PATH}/${surface}`;

export const NAV_LAYOUT_LIMITS = {
	/** Saves (PUT and DELETE together) one account may make in an hour. */
	writesPerHour: 240,
	/** Reads one account may make in a minute. */
	readsPerMinute: 60,
	/** Longest section or item id. */
	idLength: 64,
	/** Ids in one section's `order`, and in its `hidden`. */
	idsPerSection: 64,
	/** Sections in one layout. */
	sections: 16,
} as const;

/** Section and item ids: a letter or digit, then letters, digits and `._:/-`. */
export const NAV_LAYOUT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;

/** Items that can never be hidden on any surface (the item of the current page can't either). */
export const NAV_ALWAYS_SHOWN: readonly string[] = ["settings"];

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
	launcher: NavLayout | null;
	web: NavLayout | null;
}

/** `DELETE /api/me/nav-layout/:surface`: whether a saved layout was cleared. */
export interface NavLayoutRemoved {
	removed: boolean;
}

const navLayoutId = z
	.string()
	.min(1)
	.max(NAV_LAYOUT_LIMITS.idLength)
	.regex(NAV_LAYOUT_ID_PATTERN, "Not a sidebar id");

const idList = z
	.array(navLayoutId)
	.max(NAV_LAYOUT_LIMITS.idsPerSection)
	.refine((ids) => new Set(ids).size === ids.length, "Ids must not repeat");

export const navSurfaceSchema = z.enum(NAV_SURFACES);

export const navLayoutSectionSchema = z.strictObject({
	hidden: idList,
	id: navLayoutId,
	order: idList,
});

export const navLayoutSchema = z.strictObject({
	sections: z
		.array(navLayoutSectionSchema)
		.max(NAV_LAYOUT_LIMITS.sections)
		.refine(
			(sections) => new Set(sections.map((s) => s.id)).size === sections.length,
			"Section ids must not repeat"
		),
	updatedAt: z.iso.datetime(),
	version: z.literal(1),
}) satisfies z.ZodType<NavLayout>;

export const navLayoutsSchema = z.object({
	launcher: navLayoutSchema.nullable(),
	web: navLayoutSchema.nullable(),
}) satisfies z.ZodType<NavLayouts>;

export const navLayoutRemovedSchema = z.object({
	removed: z.boolean(),
}) satisfies z.ZodType<NavLayoutRemoved>;

/** A stored layout, or anything else: the layout when it has the right shape, else null. */
export function parseNavLayout(value: unknown): NavLayout | null {
	const parsed = navLayoutSchema.safeParse(value);
	return parsed.success ? parsed.data : null;
}
