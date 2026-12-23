/**
 * Featured badges (#1430): what a player shows in the badge row of their
 * profile's header: medals, level badges and achievement coins, in the order
 * they chose.
 *
 *   PUT /api/me/featured-badges  { badges: [...ids] }  → FeaturedBadgesSettings
 *
 * Only the choice is saved, and it travels with the profile
 * (`featuredBadges`). The profile draws a badge only when its player really
 * has it, so an id that was not earned shows nothing. No choice is the
 * automatic row: the best achievement coins.
 */
export const FEATURED_BADGES_PATH = "/api/me/featured-badges";

/** Most badges a player can pick. */
export const FEATURED_BADGES_MAX = 8;

/**
 * `coin`: an achievement by its id. `level`: "team", "contributor",
 * "donor", "hero", "youtube" or "twitch". `medal`: a medal of the collection
 * by its id.
 */
export type FeaturedBadgeKind = "coin" | "level" | "medal";

/** "coin:heads-up", "level:team", "medal:career-1-2". */
export const FEATURED_BADGE_ID =
	/^(?:coin|level|medal):[a-z0-9][a-z0-9-]{0,62}$/;

export interface FeaturedBadgesSettings {
	/** Your choice in order; empty: automatic. */
	badges: string[];
}

export const featuredBadgeId = (kind: FeaturedBadgeKind, key: string) =>
	`${kind}:${key}`;

/** What an id stands for, null when it is not one. */
export function parseFeaturedBadge(
	id: string
): { key: string; kind: FeaturedBadgeKind } | null {
	if (!FEATURED_BADGE_ID.test(id)) {
		return null;
	}
	const at = id.indexOf(":");
	return {
		key: id.slice(at + 1),
		kind: id.slice(0, at) as FeaturedBadgeKind,
	};
}
