// Featured badges (#1430): the badge row of a player's profile header. Only
// the choice is stored (Profile.settings.featuredBadges). Which of them the
// player has is worked out where the row is drawn, from the same reads as the
// Medals card, so nothing is checked here but the shape of the list.
import {
	FEATURED_BADGES_MAX,
	type FeaturedBadgesSettings,
} from "@hype/contracts/featured-badges";
import { ProfileModel } from "@hype/db";

import { HttpError } from "../../lib/errors";
import { socialNotFound } from "./errors";

/**
 * Saves the owner's choice; none is the automatic row. Throws 400
 * VALIDATION_ERROR for too many or a repeat, and saves nothing.
 */
export async function saveFeaturedBadges(
	userId: string,
	badges: readonly string[]
): Promise<FeaturedBadgesSettings> {
	if (badges.length > FEATURED_BADGES_MAX) {
		throw new HttpError(
			400,
			"VALIDATION_ERROR",
			`Pick at most ${FEATURED_BADGES_MAX} badges.`
		);
	}
	if (new Set(badges).size !== badges.length) {
		throw new HttpError(400, "VALIDATION_ERROR", "Pick each badge once.");
	}
	const { matchedCount } = await ProfileModel.updateOne(
		{ userId },
		badges.length > 0
			? { $set: { "settings.featuredBadges": badges } }
			: { $unset: { "settings.featuredBadges": 1 } }
	);
	if (matchedCount === 0) {
		throw socialNotFound("This profile does not exist.");
	}
	return { badges: [...badges] };
}
