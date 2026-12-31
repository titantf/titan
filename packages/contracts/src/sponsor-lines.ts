// Sponsor lines (titantf/titan#99, #953): one labelled ad line of a real
// sponsor, in the game chat and on the website's chat page. Staff book a line
// in the admin panel (/admin/sponsor-lines) and an admin approves it before
// anyone sees it. With no approved line running, nothing shows.
import { z } from "zod";

import { isoDateTimeSchema } from "./dates";

export const SPONSOR_SURFACES = ["game", "site"] as const;
export type SponsorSurface = (typeof SPONSOR_SURFACES)[number];

/** What is stored; `live`, `scheduled` and `ended` follow from the dates. */
export const SPONSOR_LINE_STATUSES = [
	"pending",
	"approved",
	"removed",
] as const;
export type SponsorLineStatus = (typeof SPONSOR_LINE_STATUSES)[number];

export const SPONSOR_LINE_STATES = [
	"pending",
	"scheduled",
	"live",
	"ended",
	"removed",
] as const;
export type SponsorLineState = (typeof SPONSOR_LINE_STATES)[number];

/**
 * Longest texts, in bytes for the three a player reads: tag, label, sponsor,
 * text, address and colour codes have to fit TF2's 254 byte chat line.
 */
export const SPONSOR_LINE_LIMITS = {
	href: 72,
	/** `href` without "https://", as the game chat prints it. */
	link: 64,
	note: 500,
	price: 100,
	sponsor: 32,
	text: 90,
} as const;

/** An https address of a named site: no port, no sign-in part, no space. */
const HREF = /^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#][!-~]*)?$/i;
export const isSponsorHref = (value: string): boolean => HREF.test(value);

/** Line breaks, colour codes and other characters nobody can see. */
const HIDDEN_CHARACTER = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
export const hasHiddenCharacter = (value: string): boolean =>
	HIDDEN_CHARACTER.test(value);

const encoder = new TextEncoder();
export const byteLength = (value: string): number =>
	encoder.encode(value).length;

/** The line as a player gets it. */
export const sponsorLineSchema = z.object({
	href: z.string(),
	id: z.string(),
	sponsor: z.string(),
	text: z.string(),
});
export type SponsorLine = z.infer<typeof sponsorLineSchema>;

/** `GET /api/chat/sponsor`: null when nothing runs or the viewer sees no ads. */
export const sponsorSlotSchema = z.object({
	line: sponsorLineSchema.nullable(),
});
export type SponsorSlot = z.infer<typeof sponsorSlotSchema>;

export const staffSponsorLineSchema = sponsorLineSchema.extend({
	/** The first moment after the booking (ISO, UTC). */
	endsAt: z.string(),
	note: z.string(),
	price: z.string(),
	/** Why staff took it down, "" while it was not. */
	removedReason: z.string(),
	/** Goes up with every change; an approval names the one it is for. */
	revision: z.number(),
	startsAt: z.string(),
	state: z.enum(SPONSOR_LINE_STATES),
	surfaces: z.array(z.enum(SPONSOR_SURFACES)),
});
export type StaffSponsorLine = z.infer<typeof staffSponsorLineSchema>;

export const staffSponsorLinesSchema = z.object({
	items: z.array(staffSponsorLineSchema),
});
export type StaffSponsorLines = z.infer<typeof staffSponsorLinesSchema>;

const shownText = (max: number) =>
	z
		.string()
		.trim()
		.min(1)
		.max(max)
		.refine((v) => !hasHiddenCharacter(v), "Use one line of plain text")
		.refine(
			(v) => byteLength(v) <= max,
			`Use at most ${max} characters (accents and emoji count for more than one)`
		);

/** What staff send: the whole line, on create and on every change. */
export const sponsorLineInputSchema = z
	.object({
		endsAt: isoDateTimeSchema,
		href: z
			.string()
			.trim()
			.max(SPONSOR_LINE_LIMITS.href)
			.refine(isSponsorHref, "Use an https address"),
		/** Who asked for it, for staff only. */
		note: z.string().trim().max(SPONSOR_LINE_LIMITS.note),
		/** What was agreed and how it is paid, for staff only. */
		price: z.string().trim().min(1).max(SPONSOR_LINE_LIMITS.price),
		/**
		 * The one the editor was opened with. The change is refused when the line
		 * has another by then; left out, it goes through.
		 */
		revision: z.number().int().min(1).optional(),
		sponsor: shownText(SPONSOR_LINE_LIMITS.sponsor),
		startsAt: isoDateTimeSchema,
		surfaces: z
			.array(z.enum(SPONSOR_SURFACES))
			.min(1)
			.max(SPONSOR_SURFACES.length)
			.refine((v) => new Set(v).size === v.length, "Name each place once"),
		text: shownText(SPONSOR_LINE_LIMITS.text),
	})
	.refine((line) => line.endsAt.getTime() > line.startsAt.getTime(), {
		message: "The line must end after it starts",
		path: ["endsAt"],
	});
/** The JSON body (dates as ISO text). */
export type SponsorLineInput = z.input<typeof sponsorLineInputSchema>;
/** The body after validation (dates as `Date`). */
export type SponsorLineValues = z.output<typeof sponsorLineInputSchema>;

/** An approval is for the text the admin read, not for a later change. */
export const sponsorLineApprovalSchema = z.object({
	revision: z.number().int().min(1),
});
export type SponsorLineApproval = z.infer<typeof sponsorLineApprovalSchema>;

/** Live from its first moment up to, not including, its end. */
export function sponsorLineState(
	line: { endsAt: Date; startsAt: Date; status: SponsorLineStatus },
	now: Date
): SponsorLineState {
	if (line.status === "removed") {
		return "removed";
	}
	const at = now.getTime();
	if (at >= line.endsAt.getTime()) {
		return "ended";
	}
	if (line.status === "pending") {
		return "pending";
	}
	return at < line.startsAt.getTime() ? "scheduled" : "live";
}
