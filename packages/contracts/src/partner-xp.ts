// Partner-server XP link (titantf/titan#1146): servers titan does not run
// (Renown first) report what each human player did, and titan pays the same
// XP as its own servers, scaled by the server's tier and capped per player and
// hour. Shared by the API (apps/server/src/services/partner-xp), the staff
// routes and the docs; the SourceMod side is titan-partner.sp.
//
// A request is signed (see `partnerCanonical`): the plugin never sends its
// secret, only `Authorization: Bearer tpk_<partner id>` and an HMAC of the
// payload. A report carries its own id, so a retried report pays once.
import { z } from "zod";

import { steamId64Schema } from "./tf2-shared/ids";

/** `trial`: new server, a share of the XP and a low cap. `partner`: full XP. */
export const PARTNER_TIERS = ["trial", "partner"] as const;
export type PartnerTier = (typeof PARTNER_TIERS)[number];

/** `paused`: reports are answered 403 until staff resume it. `revoked`: the key is dead. */
export const PARTNER_STATUSES = ["active", "paused", "revoked"] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

/** Percent of the titan XP a player earns on a server of this tier. */
export const PARTNER_TIER_XP_PCT = {
	partner: 100,
	trial: 25,
} as const satisfies Record<PartnerTier, number>;

/** Most partner XP one player earns per UTC hour, by the reporting server's tier. */
export const PARTNER_PLAYER_HOURLY_CAP = {
	partner: 8000,
	trial: 1500,
} as const satisfies Record<PartnerTier, number>;

/**
 * Most XP one server pays per UTC hour. Going over pauses the server
 * (anomaly: far above what a full server earns) until staff look at it.
 */
export const PARTNER_SERVER_HOURLY_CAP = {
	partner: 250_000,
	trial: 40_000,
} as const satisfies Record<PartnerTier, number>;

/**
 * Counters a report may carry per player, each paid at the titan base XP of
 * the same reason (`ECONOMY_XP_BASE` of @hype/game-contract). MvM ones count
 * on MvM maps only.
 */
export const PARTNER_COUNTERS = [
	"assist",
	"giantKill",
	"kill",
	"missionCompleted",
	"robotKill",
	"roundComplete",
	"roundWon",
	"tankDestroyed",
	"waveCompleted",
] as const;
export type PartnerCounter = (typeof PARTNER_COUNTERS)[number];

/** Reports older than this are refused (the plugin's queue gives up on them too). */
export const PARTNER_REPORT_MAX_AGE_S = 72 * 3600;
/** The signed request time may differ from the server clock by this much. */
export const PARTNER_SIGNATURE_SKEW_S = 300;
/** Longest window one report may cover. */
export const PARTNER_WINDOW_MAX_S = 3600;
/** Players per report (a TF2 server holds at most 101 slots). */
export const PARTNER_PLAYERS_MAX = 101;
/** The payload string's length limit. */
export const PARTNER_PAYLOAD_MAX = 48_000;

export const PARTNER_KEY_PREFIX = "tpk_";
export const PARTNER_HEADERS = {
	signature: "x-titan-signature",
	timestamp: "x-titan-timestamp",
} as const;
export const PARTNER_SIGNATURE_VERSION = "titan-partner-v1";

/**
 * The string the HMAC covers: version, partner id, request time (unix
 * seconds) and the sha256 (hex) of the payload, one per line. The HMAC key is
 * the sha256 (hex, 64 characters) of the key's secret part.
 */
export const partnerCanonical = (parts: {
	partnerId: string;
	payloadSha256: string;
	timestamp: string;
}): string =>
	[
		PARTNER_SIGNATURE_VERSION,
		parts.partnerId,
		parts.timestamp,
		parts.payloadSha256,
	].join("\n");

const count = z.number().int().min(0).max(100_000).optional();

export const partnerPlayerSchema = z.object({
	assist: count,
	giantKill: count,
	kill: count,
	missionCompleted: count,
	robotKill: count,
	roundComplete: count,
	roundWon: count,
	/** Seconds the player was on a team and not AFK in the window. */
	seconds: z.number().int().min(0).max(PARTNER_WINDOW_MAX_S),
	steamId: steamId64Schema,
	tankDestroyed: count,
	waveCompleted: count,
});
export type PartnerPlayerLine = z.infer<typeof partnerPlayerSchema>;

/** The signed payload (a JSON string inside the request body). */
export const partnerReportSchema = z.object({
	/** Unix seconds the window ended (when the report was made). */
	at: z.number().int().positive(),
	/** Unix seconds the window started. */
	from: z.number().int().positive(),
	/** The report's own id: the same id is paid once. */
	id: z.string().regex(/^[A-Za-z0-9_.:-]{8,80}$/u),
	map: z.string().max(64).optional(),
	/** True on Mann vs. Machine maps (the MvM counters count only then). */
	mvm: z.boolean().optional(),
	players: z.array(partnerPlayerSchema).max(PARTNER_PLAYERS_MAX),
	v: z.literal(1),
});
export type PartnerReport = z.infer<typeof partnerReportSchema>;

export const partnerReportBodySchema = z.object({
	payload: z.string().min(2).max(PARTNER_PAYLOAD_MAX),
});

export const partnerReportResultSchema = z.object({
	/** True when this report id was already paid (nothing paid again). */
	duplicate: z.boolean(),
	players: z.array(
		z.object({
			/** No titan account yet: the XP is kept for the player to claim. */
			held: z.boolean(),
			steamId: z.string(),
			/** XP paid (or held) for this report. */
			xp: z.number().int(),
		})
	),
	reportId: z.string(),
});
export type PartnerReportResult = z.infer<typeof partnerReportResultSchema>;

/* ---------------------------------- staff ---------------------------------- */

export const partnerServerSchema = z.object({
	createdAt: z.string(),
	id: z.string(),
	/** Last 4 characters of the key, to tell keys apart. */
	keyHint: z.string(),
	lastReportAt: z.string().nullable(),
	name: z.string(),
	note: z.string(),
	pausedReason: z.string(),
	reports: z.number().int(),
	status: z.enum(PARTNER_STATUSES),
	tier: z.enum(PARTNER_TIERS),
	/** titan's staff get SourceMod admin there (`GET /api/partner/v1/staff`). */
	titanStaff: z.boolean(),
	/** XP paid to players since the server joined. */
	xpPaid: z.number().int(),
});
export type PartnerServerView = z.infer<typeof partnerServerSchema>;

/** Create and rotate answer with the full key, shown this once. */
export const partnerServerKeySchema = z.object({
	key: z.string(),
	server: partnerServerSchema,
});

export const partnerServerCreateSchema = z.object({
	name: z.string().trim().min(2).max(64),
	note: z.string().trim().max(300).optional(),
	tier: z.enum(PARTNER_TIERS).optional(),
});

export const partnerServerUpdateSchema = z.object({
	note: z.string().trim().max(300).optional(),
	status: z.enum(["active", "paused"]).optional(),
	tier: z.enum(PARTNER_TIERS).optional(),
	titanStaff: z.boolean().optional(),
});

/* ------------------------------- titan staff ------------------------------- */
// titan's staff on partner servers titan trusts (Renown and its Attack on
// Teufort servers, titantf/titan#57): the plugin pulls the list with a signed
// GET (the payload is the empty string) and makes each one a SourceMod admin
// with the flags they hold on titan's own servers (grants for every server
// only; Titan+ flags stay on titan). Staff turn it on per server
// (`titanStaff`); a staff change reaches the server at its next refresh.

/** The plugin asks again after this many seconds (and at every map start). */
export const PARTNER_STAFF_REFRESH_S = 300;

export const partnerStaffAdminSchema = z.object({
	/** SourceMod flag letters, never `z`. */
	flags: z.string(),
	immunity: z.number().int().min(0).max(100),
	name: z.string(),
	/** titan site role: mod, admin or root. */
	role: z.string(),
	/** `[U:1:<account id>]`, the identity SourceMod binds the admin to. */
	steamId3: z.string(),
	steamId64: z.string(),
});
export type PartnerStaffAdmin = z.infer<typeof partnerStaffAdminSchema>;

export const partnerStaffSchema = z.object({
	admins: z.array(partnerStaffAdminSchema),
	/** False until titan staff turn `titanStaff` on for this server (no admins then). */
	enabled: z.boolean(),
	refreshSeconds: z.number().int(),
});
export type PartnerStaff = z.infer<typeof partnerStaffSchema>;
