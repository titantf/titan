// Eligibility for staff applications (#500): what each position asks of an
// applicant's account, checked by the server from real data (playtime, days
// played, level, account age, linked Discord, ban record). GET
// /api/support/applications/:position/eligibility returns the checklist; the
// real submit refuses an applicant who misses any check. Server:
// apps/server/src/services/support/submissions/eligibility.ts.
//
// A new application type (Titan Police, #260) is one more entry here and in
// STAFF_POSITIONS. Change a number here and the page, the checklist and the
// server refusal all follow.
import { z } from "zod";

import { STAFF_POSITIONS, type StaffPosition } from "./staff-applications";

/** The signals an application can ask for, in checklist order. */
export const ELIGIBILITY_CHECKS = [
	"moderatorDays",
	"staffCases",
	"hours",
	"activeDays",
	"level",
	"accountDays",
	"discord",
	"cleanRecord",
] as const;
export type EligibilityCheckKey = (typeof ELIGIBILITY_CHECKS)[number];

export interface EligibilityRules {
	/** Days since the Titan account was made. */
	accountDays?: number;
	/** Days with at least one join on a titan server, out of the last `window`. */
	activeDays?: { days: number; window: number };
	/**
	 * No active ban, and no ban issued in the last this many days (0: only
	 * an active ban counts).
	 */
	cleanDays?: number;
	/** A Discord account linked in Settings → Connections. */
	discord?: boolean;
	/** Hours on titan servers (server playtime counter). */
	hours?: number;
	/** Level from all XP ever earned (a rebirth does not undo it). */
	level?: number;
	/** A moderator now, and for at least this many days (#1509). */
	moderatorDays?: number;
	/** Reports, tickets and appeals handled as staff in the last `window` days. */
	staffCases?: { cases: number; window: number };
}

/**
 * What each position asks for. Moderator keeps the 100 hours its pledge
 * always named; admin comes after moderator, so it asks for a moderator's
 * record on top of a longer, steadier one (#1509); Hero is a community title,
 * so a lighter bar; card designers are judged on their art, so only a clean
 * record. Moderator stays at or under admin on every line.
 *
 * Admin's numbers were checked on the live site in December 2026: every
 * active player who meets moderator's numbers is over level 50, and the
 * busiest staff handled 2 cases in 30 days (about 11 tickets came in). Raise
 * `staffCases` when more tickets come in.
 */
export const ELIGIBILITY_RULES: Record<StaffPosition, EligibilityRules> = {
	admin: {
		accountDays: 90,
		activeDays: { days: 12, window: 30 },
		cleanDays: 180,
		discord: true,
		hours: 300,
		level: 50,
		moderatorDays: 90,
		staffCases: { cases: 2, window: 30 },
	},
	"card-designer": { cleanDays: 0 },
	hero: {
		accountDays: 14,
		activeDays: { days: 4, window: 30 },
		cleanDays: 30,
		hours: 25,
		level: 5,
	},
	moderator: {
		accountDays: 30,
		activeDays: { days: 8, window: 30 },
		cleanDays: 90,
		discord: true,
		hours: 100,
		level: 10,
	},
};

/** "View as" choices of the staff preview (#1360). */
export const VIEW_AS = ["eligible", "ineligible"] as const;
export type ViewAs = (typeof VIEW_AS)[number];

export const eligibilityCheckSchema = z.object({
	/** Short line under the label: where the number comes from or how to fix it. */
	detail: z.string(),
	/** What the account has, in `unit`s (1 or 0 for yes/no checks). */
	have: z.number(),
	key: z.enum(ELIGIBILITY_CHECKS),
	label: z.string(),
	met: z.boolean(),
	/** What the position asks for, in `unit`s. */
	need: z.number(),
	unit: z.enum(["hours", "days", "level", "cases", "yes"]),
});
export type EligibilityCheck = z.infer<typeof eligibilityCheckSchema>;

export const eligibilitySchema = z.object({
	checks: z.array(eligibilityCheckSchema),
	eligible: z.boolean(),
	/** Answers the server already knows, to fill in the form. */
	known: z.object({
		email: z.string().nullable(),
		nickname: z.string().nullable(),
		steamProfile: z.string().nullable(),
	}),
	position: z.enum(STAFF_POSITIONS),
	/** Set when a staff member previews as an eligible or ineligible player. */
	viewAs: z.enum(VIEW_AS).nullable(),
});
export type Eligibility = z.infer<typeof eligibilitySchema>;

/** Body of POST /applications/:position/dry-run (#1360): nothing is stored. */
export const dryRunResultSchema = z.object({
	/** Why a real submit would be refused, or null when it would go through. */
	block: z.string().nullable(),
	eligibility: eligibilitySchema,
	saved: z.literal(false),
});
export type DryRunResult = z.infer<typeof dryRunResultSchema>;

export const isViewAs = (v: string | null | undefined): v is ViewAs =>
	VIEW_AS.includes(v as ViewAs);
