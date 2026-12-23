// What an age answer stores on the user row, shared by the website
// (routes/core/age.ts) and the in-game 18+ question
// (services/game/casino/arcade.ts).
import { MINOR_IN_GAME, type StoredAgeBracket } from "@hype/contracts/age";

/** The user fields written when a player's answer moves them to `next`. */
export function ageAnswerFields(
	next: StoredAgeBracket,
	now: Date
): Record<string, unknown> {
	switch (next) {
		case "under16":
			return { ageBracket: next, ageRestrictedAt: now };
		case MINOR_IN_GAME:
			// Not a 16+ confirmation, so no time of one.
			return { ageBracket: next };
		case "16plus":
		case "under18":
			return { ageBracket: next, ageConfirmedAt: now };
		default:
			return { adultConfirmedAt: now, ageBracket: next, ageConfirmedAt: now };
	}
}
