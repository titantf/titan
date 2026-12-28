// Sponsored servers on the staff side (titantf/titan#672 S2/S4, #956): a
// registry game server that a player sponsors. Staff can make a server
// sponsored by hand ("adopted", no ticket or order) and remove the sponsor
// again. The `sponsored_servers` model (@hype/db) stores one row per game
// server.
import { z } from "zod";

import { isoDateTimeSchema } from "./dates";

/** Billing plans, the same names as a Startup order's plan. */
export const SPONSORED_SERVER_PLANS = [
	"Monthly",
	"Biannually",
	"Annually",
] as const;
export type SponsoredServerPlan = (typeof SPONSORED_SERVER_PLANS)[number];

/**
 * Where a sponsored server row came from: a paid Startup order (filled by
 * the sync job) or adopted by staff without one.
 */
export const SPONSORED_SERVER_SOURCES = ["order", "adopted"] as const;
export type SponsoredServerSource = (typeof SPONSORED_SERVER_SOURCES)[number];

/** Most co-admins (SteamIDs) a sponsor can add to their server. */
export const SPONSORED_CO_ADMINS_MAX = 5;
/** Longest staff note on a sponsored server. */
export const SPONSOR_NOTE_MAX = 200;

const objectIdString = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");

/** PUT /api/servers/admin/registry/:id/sponsor: make a server sponsored. */
export const makeSponsoredSchema = z.object({
	note: z.string().trim().max(SPONSOR_NOTE_MAX).default(""),
	ownerId: objectIdString,
	/** Last paid day; left out for no end date. */
	paidUntil: isoDateTimeSchema.optional(),
	plan: z.enum(SPONSORED_SERVER_PLANS).default("Monthly"),
});
export type MakeSponsoredInput = z.input<typeof makeSponsoredSchema>;

/** PATCH /api/servers/admin/registry/:id/sponsor: only the staff note. */
export const sponsorNoteSchema = z.object({
	note: z.string().trim().max(SPONSOR_NOTE_MAX),
	/** The sponsor the note is about, so it never lands on the next one. */
	ownerId: objectIdString,
});
export type SponsorNoteInput = z.input<typeof sponsorNoteSchema>;

/** The active sponsor of a registry server, as staff see it. */
export const registrySponsorSchema = z.object({
	note: z.string(),
	ownerAvatar: z.string(),
	ownerId: z.string(),
	ownerName: z.string(),
	ownerSteamId: z.string(),
	paidUntil: z.string().nullable(),
	plan: z.enum(SPONSORED_SERVER_PLANS),
	source: z.enum(SPONSORED_SERVER_SOURCES),
	startedAt: z.string(),
});
export type RegistrySponsor = z.infer<typeof registrySponsorSchema>;

/** DELETE /api/servers/admin/registry/:id/sponsor. */
export const removeSponsorResultSchema = z.object({ removed: z.boolean() });
