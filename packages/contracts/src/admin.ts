// Admin console contracts (`/api/admin/*`): request schemas the server
// validates with and the response types web clients render.

import { z } from "zod";
import { isoDateTimeSchema } from "./dates";

import type { PageResult } from "./pagination";

/* -------------------------------------------------------------------------- */
/* Enums (must match the mongoose enums in @hype/db; asserted in tests)        */
/* -------------------------------------------------------------------------- */

export const STAFF_ROLE_VALUES = ["mod", "admin", "root"] as const;
export type StaffRoleValue = (typeof STAFF_ROLE_VALUES)[number];

export const SITE_ALERT_KEY_VALUES = ["global", "home"] as const;
export type SiteAlertKey = (typeof SITE_ALERT_KEY_VALUES)[number];

/** Fixed-copy cross-promotions an admin turns on or off (/admin/alerts). */
export const SITE_PROMO_KEY_VALUES = ["renown"] as const;
export type SitePromoKey = (typeof SITE_PROMO_KEY_VALUES)[number];

export const SITE_ALERT_COLOR_VALUES = [
	"gradient",
	"primary",
	"info",
	"warning",
	"danger",
	"success",
	"light",
	"dark",
] as const;
export type SiteAlertColor = (typeof SITE_ALERT_COLOR_VALUES)[number];

export const SITE_ALERT_VIDEO_VALUES = ["none", "twitch", "youtube"] as const;
export type SiteAlertVideoType = (typeof SITE_ALERT_VIDEO_VALUES)[number];

export const DISCORD_CHANNEL_VALUES = ["news", "rules", "updates"] as const;
export type DiscordChannelKey = (typeof DISCORD_CHANNEL_VALUES)[number];

export const SERVER_LOG_STATUS_VALUES = [
	"none",
	"optional",
	"required",
	"submitted",
	"rejected",
	"not_accepted",
] as const;
export type ServerLogStatus = (typeof SERVER_LOG_STATUS_VALUES)[number];

export const ADMIN_CURRENCY_VALUES = [
	"credits",
	"gems",
	"luckycoins",
	"tokens",
] as const;

/** Upper bound per single balance adjustment (sanity guard against typos). */
export const MAX_BALANCE_ADJUSTMENT = 1_000_000_000;

/** Max follow-up explanation length (legacy textarea). */
export const FOLLOWUP_MAX_LENGTH = 2000;

/** SourceMod admin flags (a–z) with optional ":immunity" (0–100). */
export const STAFF_FLAGS_RE = /^[a-z]{0,26}(?::\d{1,3})?$/;

/* -------------------------------------------------------------------------- */
/* Requests                                                                    */
/* -------------------------------------------------------------------------- */

const httpsUrl = z
	.string()
	.trim()
	.max(512)
	.url()
	.refine((u) => u.startsWith("https://"), "Must be an https URL");

const optionalUrl = z.union([z.literal(""), httpsUrl]);

/** PUT /api/admin/alerts/:key — empty title + message hides the alert. */
export const alertInputSchema = z.object({
	background: optionalUrl.default(""),
	color: z.enum(SITE_ALERT_COLOR_VALUES),
	/** Icon name (legacy FontAwesome class); letters, digits, dashes, spaces. */
	icon: z
		.string()
		.trim()
		.max(64)
		.regex(/^[\w -]*$/, "Invalid icon")
		.default(""),
	message: z.string().max(5000).default(""),
	title: z.string().max(200).default(""),
	videoLink: z.string().trim().max(64).default(""),
	videoType: z.enum(SITE_ALERT_VIDEO_VALUES).default("none"),
});
export type AlertInput = z.input<typeof alertInputSchema>;

/** PUT /api/admin/promos/:key — explicit target state, so a retry never flips it. */
export const promoInputSchema = z.object({ enabled: z.boolean() });
export type PromoInput = z.input<typeof promoInputSchema>;

export const DEFAULT_DISCORD_COLOR = "#4bdeff";

/** Discord embed body (announce + server-to-server updates). */
export const discordEmbedSchema = z.object({
	color: z
		.string()
		.regex(/^#?[0-9a-f]{6}$/i, "Invalid colour")
		.default(DEFAULT_DISCORD_COLOR),
	message: z.string().trim().min(1).max(4096),
	thumbnail: optionalUrl.optional(),
	title: z.string().trim().min(1).max(256),
	url: optionalUrl.optional(),
});

/** POST /api/admin/discord/announce */
export const discordAnnounceSchema = discordEmbedSchema.extend({
	channel: z.enum(DISCORD_CHANNEL_VALUES),
});
export type DiscordAnnounceInput = z.input<typeof discordAnnounceSchema>;

/** POST /api/admin/users/:id/ban */
export const banInputSchema = z.object({
	/** Omit (or 0) for a permanent ban. */
	expiresInDays: z.coerce.number().int().min(0).max(3650).optional(),
	reason: z.string().trim().min(1).max(500),
});
export type BanInput = z.input<typeof banInputSchema>;

/**
 * Reason for a consequential staff action (unban, sign-out, role removal,
 * deletes, restocks…), stored in the staff audit log.
 */
export const staffReasonSchema = z.object({
	reason: z.string().trim().min(3).max(500),
});
export type StaffReasonInput = z.input<typeof staffReasonSchema>;

/**
 * POST /api/admin/users/:id/balance — the `Idempotency-Key` header is the
 * ledger reference (one adjustment per key).
 */
export const balanceInputSchema = z.object({
	/** Signed integer; credits are in cents. */
	amount: z
		.number()
		.int()
		.refine(
			(n) => n !== 0 && Math.abs(n) <= MAX_BALANCE_ADJUSTMENT,
			"Invalid amount"
		),
	currency: z.enum(ADMIN_CURRENCY_VALUES),
	/** Why: shown to staff in the ledger next to who made the change. */
	note: z.string().trim().min(3).max(200),
});
export type BalanceInput = z.input<typeof balanceInputSchema>;

/** PUT /api/admin/staff/:id */
export const staffInputSchema = z.object({
	/** ISO date; null/omitted = permanent (legacy expire 0). */
	expiresAt: isoDateTimeSchema.nullable().optional(),
	/** Flags are adjusted so they derive `role` (see services/admin/staff). */
	flags: z.string().trim().regex(STAFF_FLAGS_RE, "Invalid flags").optional(),
	nickname: z.string().trim().max(64).default(""),
	role: z.enum(STAFF_ROLE_VALUES),
});
export type StaffInput = z.input<typeof staffInputSchema>;

/** POST /api/admin/activity/:id/review */
export const reviewInputSchema = z.object({
	action: z.enum(["request", "reject"]),
});

/** POST /api/admin/activity/:id/followup */
export const followupInputSchema = z.object({
	explanation: z.string().trim().min(1).max(FOLLOWUP_MAX_LENGTH),
});

/* -------------------------------------------------------------------------- */
/* Responses (JSON: dates are ISO strings)                                     */
/* -------------------------------------------------------------------------- */

export interface ServerLogRow {
	/** @deprecated alias of `id` (removed after 2027-01-31). */
	_id: string;
	actorId?: string;
	createdAt: string;
	explainedAt?: string;
	explanation: string;
	hostname: string;
	id: string;
	legacyId?: number;
	message: string;
	name: string;
	reviewedAt?: string;
	status: ServerLogStatus;
	steamId: string;
}

export interface AdminOverview {
	banned: number;
	logsThisWeek: number;
	myActionRequired: number;
	pendingReview: number;
	role: string;
	staff: number;
}

export type ActivityResponse =
	| { view: "team"; past: ServerLogRow[]; queue: ServerLogRow[] }
	| { view: "mine"; actionRequired: ServerLogRow[]; past: ServerLogRow[] };

export interface AdminUserRow {
	avatar: string;
	banExpires: string | null;
	banned: boolean;
	createdAt: string | null;
	id: string;
	/** Profile join date (what `sort=joined` orders by). */
	joinedAt: string | null;
	lastSeenWebAt: string | null;
	name: string;
	/** Titan Plus never ends. */
	plusLifetime: boolean;
	/** The Titan Plus time is only the staff perk: not a subscriber. */
	plusStaffPerk: boolean;
	/** End of Titan Plus (past, future, or the far-future lifetime date). */
	plusUntil: string | null;
	role: string;
	steamId: string;
	username: string | null;
}

/** Totals for the players filter chips (`counts=1`). */
export interface AdminUserCounts {
	all: number;
	banned: number;
	/** Active Titan Plus, staff perk excluded. */
	plus: number;
	staff: number;
}

export type AdminUserPage = PageResult<AdminUserRow> & {
	/** Present when the request asked for `counts=1`. */
	counts?: AdminUserCounts;
};

export interface LedgerRow {
	/** @deprecated alias of `id` (removed after 2027-01-31). */
	_id?: string;
	balanceAfter: number;
	createdAt: string;
	currency: string;
	delta: number;
	id: string;
	meta?: { note?: string } | null;
	reason: string;
}

/** Staff metadata from the RoleGrant (legacy `role` row). */
export interface StaffMeta {
	expiresAt: string | null;
	flags: string;
	nickname: string;
	role: string;
}

/**
 * Active session. `ipAddress` / `userAgent` / `impersonatedBy` are present
 * only when `AdminUserDetail.sessionDetails` is true (admin+ viewing a lower
 * role, or yourself); mods see date + country.
 */
export interface AdminSessionRow {
	country: string;
	createdAt: string;
	id: string;
	impersonatedBy?: string | null;
	ipAddress?: string | null;
	userAgent?: string | null;
}

export interface BanHistoryRow {
	bannedById: string | null;
	createdAt: string;
	expiresAt: string | null;
	id: string;
	legacyId: string | null;
	permanent: boolean;
	reason: string;
	revokedAt: string | null;
}

export interface AdminUserDetail {
	balances: Record<string, number>;
	/** Ban history, newest first (older API builds omit it). */
	bans?: BanHistoryRow[];
	ledger: LedgerRow[];
	logs: ServerLogRow[];
	profile: {
		avatar: string;
		country: string;
		/** null: imported player without a known join date. */
		joinedAt: string | null;
		lastPlayedAt: string | null;
		lastSeenWebAt: string | null;
		name: string;
		plusLifetime: boolean;
		/** The Titan Plus time is only the staff perk: not a subscriber. */
		plusStaffPerk: boolean;
		plusUntil: string | null;
		score: number;
		status: string;
		steamId: string;
		username: string | null;
	} | null;
	sessionDetails: boolean;
	sessions: AdminSessionRow[];
	staff: StaffMeta | null;
	user: {
		banExpires: string | null;
		banned: boolean;
		banReason: string | null;
		createdAt: string | null;
		id: string;
		image: string | null;
		name: string;
		role: string;
		steamId: string | null;
	};
}

export interface StaffRow extends StaffMeta {
	id: string;
	image: string | null;
	name: string;
	steamId: string;
}

export interface SiteAlert {
	active: boolean;
	background: string;
	color: SiteAlertColor;
	icon: string;
	key: SiteAlertKey;
	message: string;
	messageHtml: string;
	title: string;
	version: string;
	videoLink: string;
	videoType: SiteAlertVideoType;
}

/** A cross-promotion: the copy lives in the web app, staff only switch it. */
export interface SitePromo {
	/** Off until an admin turns it on. */
	enabled: boolean;
	key: SitePromoKey;
	/** Last switch (ISO), or null when it was never set. */
	updatedAt: string | null;
}

export type SitePromos = Record<SitePromoKey, SitePromo>;

/**
 * GET /api/admin/alerts (public): both site alerts and the promotions
 * (`promos`; clients read a missing entry as off).
 */
export type SiteAlerts = Record<SiteAlertKey, SiteAlert> & {
	promos: SitePromos;
};

export interface DiscordChannelOption {
	configured: boolean;
	key: DiscordChannelKey;
	label: string;
}

/** POST /api/admin/users/:id/balance response. */
export interface BalanceResult {
	balances: Record<(typeof ADMIN_CURRENCY_VALUES)[number], number>;
}
