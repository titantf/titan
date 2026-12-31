// Seasonal events (titantf/titan#144): Titan's big official events of the
// year (Halloween, Smissmas, Lunar New Year, anniversaries), shown on
// /events/seasonal. Staff write them in the admin panel
// (/admin/seasonal-events); the API answers each with its status, so no page
// needs a clock of its own.
import { z } from "zod";

import { isoDateTimeSchema } from "./dates";
import { editVersionSchema } from "./edit-version";

export const SEASONAL_EVENT_KINDS = [
	"halloween",
	"smissmas",
	"lunar-new-year",
	"anniversary",
	"other",
] as const;
export type SeasonalEventKind = (typeof SEASONAL_EVENT_KINDS)[number];

export const SEASONAL_EVENT_STATUSES = ["current", "upcoming", "past"] as const;
export type SeasonalEventStatus = (typeof SEASONAL_EVENT_STATUSES)[number];

/** Longest texts and lists the API takes; the staff form uses the same. */
export const SEASONAL_EVENT_LIMITS = {
	href: 300,
	label: 40,
	links: 6,
	reward: 200,
	rewards: 12,
	summary: 600,
	title: 80,
} as const;

/** A page of ours ("/advent") or an https address; never `//host` or a space. */
const SAFE_HREF = /^(?:\/(?!\/)|https:\/\/)\S*$/;
export const isSeasonalHref = (value: string): boolean => SAFE_HREF.test(value);

/** An event as every visitor sees it. */
export const seasonalEventSchema = z.object({
	/** Picture behind the card: a site path, an https address or "". */
	banner: z.string(),
	/** The first moment after the event (ISO, UTC). */
	endsAt: z.string(),
	id: z.string(),
	kind: z.enum(SEASONAL_EVENT_KINDS),
	links: z.array(z.object({ href: z.string(), label: z.string() })),
	rewards: z.array(z.string()),
	startsAt: z.string(),
	status: z.enum(SEASONAL_EVENT_STATUSES),
	summary: z.string(),
	title: z.string(),
});
export type SeasonalEvent = z.infer<typeof seasonalEventSchema>;

export const seasonalEventsSchema = z.object({
	items: z.array(seasonalEventSchema),
});
export type SeasonalEvents = z.infer<typeof seasonalEventsSchema>;

/** The staff view: drafts too. */
export const staffSeasonalEventSchema = seasonalEventSchema.extend({
	published: z.boolean(),
	/** Send it back with a change (`editVersionSchema`). */
	version: z.string().nullable(),
});
export type StaffSeasonalEvent = z.infer<typeof staffSeasonalEventSchema>;

export const staffSeasonalEventsSchema = z.object({
	items: z.array(staffSeasonalEventSchema),
});
export type StaffSeasonalEvents = z.infer<typeof staffSeasonalEventsSchema>;

const HREF_MESSAGE = "Use a page on this site (/advent) or an https address";

/** What staff send: the whole event, on create and on every change. */
export const seasonalEventInputSchema = z
	.object({
		banner: z
			.string()
			.trim()
			.max(SEASONAL_EVENT_LIMITS.href)
			.refine((v) => v === "" || isSeasonalHref(v), HREF_MESSAGE),
		endsAt: isoDateTimeSchema,
		kind: z.enum(SEASONAL_EVENT_KINDS),
		links: z
			.array(
				z.object({
					href: z
						.string()
						.trim()
						.min(1)
						.max(SEASONAL_EVENT_LIMITS.href)
						.refine(isSeasonalHref, HREF_MESSAGE),
					label: z.string().trim().min(1).max(SEASONAL_EVENT_LIMITS.label),
				})
			)
			.max(SEASONAL_EVENT_LIMITS.links),
		published: z.boolean(),
		rewards: z
			.array(z.string().trim().min(1).max(SEASONAL_EVENT_LIMITS.reward))
			.max(SEASONAL_EVENT_LIMITS.rewards),
		startsAt: isoDateTimeSchema,
		summary: z.string().trim().min(1).max(SEASONAL_EVENT_LIMITS.summary),
		title: z.string().trim().min(1).max(SEASONAL_EVENT_LIMITS.title),
		version: editVersionSchema,
	})
	.refine((e) => e.endsAt.getTime() > e.startsAt.getTime(), {
		message: "The event must end after it starts",
		path: ["endsAt"],
	});
/** The JSON body (dates as ISO text). */
export type SeasonalEventInput = z.input<typeof seasonalEventInputSchema>;
/** The body after validation (dates as `Date`). */
export type SeasonalEventValues = z.output<typeof seasonalEventInputSchema>;

/** Current from its first moment up to, not including, its end. */
export function seasonalEventStatus(
	event: { endsAt: Date; startsAt: Date },
	now: Date
): SeasonalEventStatus {
	const at = now.getTime();
	if (at < event.startsAt.getTime()) {
		return "upcoming";
	}
	return at < event.endsAt.getTime() ? "current" : "past";
}

/**
 * The page's three sections, each in the order a player cares about: the
 * event ending first, the event starting first, the event that ended last.
 */
export function groupSeasonalEvents<
	T extends Pick<SeasonalEvent, "endsAt" | "startsAt" | "status">,
>(items: readonly T[]): Record<SeasonalEventStatus, T[]> {
	const of = (status: SeasonalEventStatus) =>
		items.filter((e) => e.status === status);
	const time = (iso: string) => new Date(iso).getTime();
	return {
		current: of("current").sort((a, b) => time(a.endsAt) - time(b.endsAt)),
		past: of("past").sort((a, b) => time(b.endsAt) - time(a.endsAt)),
		upcoming: of("upcoming").sort(
			(a, b) => time(a.startsAt) - time(b.startsAt)
		),
	};
}
