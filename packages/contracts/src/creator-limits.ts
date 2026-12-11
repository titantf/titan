// Creator tag rules without zod, for client bundles (`@hype/contracts/creator`
// re-exports them next to its schemas). The creator tag is the "YouTuber" /
// "Twitch Streamer" chat prefix; titan.tf sets it from its own data (an
// approved sponsorship or a staff edit), never from an outside API.

/** Platforms a creator tag can name (snapshot `social.creator` keys). */
export const CREATOR_PLATFORMS = ["twitch", "youtube"] as const;
export type CreatorPlatform = (typeof CREATOR_PLATFORMS)[number];

/** Who set the current tag: an approved sponsorship or a staff edit. */
export const CREATOR_SOURCES = ["sponsorship", "admin"] as const;
export type CreatorSource = (typeof CREATOR_SOURCES)[number];

/** Sponsorship request review state (`SponsorshipRequest.status`). */
export const SPONSORSHIP_STATUSES = ["pending", "approved"] as const;
export type SponsorshipStatus = (typeof SPONSORSHIP_STATUSES)[number];

export const CREATOR_HANDLE_MAX = 128;

/** A channel or account handle (the game prints it, so no markup characters). */
export const CREATOR_HANDLE_RE = /^[A-Za-z0-9_.-]{1,128}$/u;

/** Same rule for an HTML `pattern` attribute (an optional leading "@"). */
export const CREATOR_HANDLE_PATTERN = "@?[A-Za-z0-9_.\\-]{1,128}";

const LEADING_AT = /^@/u;

/** Trimmed handle with a leading "@" removed, or null when it breaks the rule. */
export function normalizeCreatorHandle(raw: string): string | null {
	const handle = raw.trim().replace(LEADING_AT, "");
	return CREATOR_HANDLE_RE.test(handle) ? handle : null;
}

export const CREATOR_HANDLE_HINT =
	"Use letters, digits, dots, dashes and underscores only (a leading @ is fine).";
