// The zod checks of a sidebar layout (./nav-layout), for the API and the
// database. Clients import ./nav-layout alone, so zod stays out of their
// first load.
import { z } from "zod";

import {
	NAV_LAYOUT_ID_PATTERN,
	NAV_LAYOUT_LIMITS,
	NAV_SURFACES,
	type NavLayout,
	type NavLayouts,
} from "./nav-layout";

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

/** A stored layout, or anything else: the layout when it has the right shape, else null. */
export function parseNavLayout(value: unknown): NavLayout | null {
	const parsed = navLayoutSchema.safeParse(value);
	return parsed.success ? parsed.data : null;
}
