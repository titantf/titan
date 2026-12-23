import { isAgeConfirmed, isMinor } from "@hype/contracts/age";

/**
 * May the website show this signed-in player an ad (titantf/titan#953)? Never
 * to Titan+ members (staff count as Titan+ on the account surfaces) and never
 * to a player who said they are under 18. The website also waits for the 16+
 * answer: until then the age is unknown.
 *
 * Decided here because the browser cannot: a player who said "under 18" in
 * the game reaches clients as "not answered" (`MINOR_IN_GAME`).
 */
export const showsSiteAds = ({
	ageBracket,
	plus,
}: {
	/** The stored bracket (`ageBracketOf`), not the one sent to clients. */
	ageBracket: unknown;
	plus: boolean;
}): boolean => !(plus || isMinor(ageBracket)) && isAgeConfirmed(ageBracket);
