import { type AgeBracket, isAdult, isMinor } from "@hype/contracts/age";

/** The viewer: `null` is signed out, `undefined` is still loading (useMe). */
type Viewer =
	{ age?: { bracket?: AgeBracket | null } | null } | null | undefined;

/**
 * What the 18+ gate shows on a game of chance and on the inventory's Chests
 * view (arcade-age-gate.tsx):
 * - `page`: the page itself;
 * - `question`: the 18+ question instead of the page;
 * - `nothing`: an under-18 player (chance-games.tsx answers 404 before this).
 */
export type ArcadeGateView = "nothing" | "page" | "question";

export function arcadeGateView(me: Viewer, pathname: string): ArcadeGateView {
	if (pathname.endsWith("/fair") || !me) {
		return "page";
	}
	const bracket = me.age?.bracket ?? null;
	if (isAdult(bracket)) {
		return "page";
	}
	return isMinor(bracket) ? "nothing" : "question";
}

/**
 * What the Arcade landing shows. It is open to everyone, because Titan Farm,
 * The Climb and the other games without a stake are (#1753):
 * - `all`: every game, for a confirmed player;
 * - `sign-in`: every game, with the "Sign in with Steam to confirm you're 18+"
 *   card (the in-game message sends players to titan.tf/arcade to confirm);
 * - `question`: every game, with the 18+ question;
 * - `open-games`: only the games without a stake, for an under-18 player.
 */
export type ArcadeLandingView = "all" | "open-games" | "question" | "sign-in";

export function arcadeLandingView(
	me: Exclude<Viewer, undefined>
): ArcadeLandingView {
	if (!me) {
		return "sign-in";
	}
	const bracket = me.age?.bracket ?? null;
	if (isAdult(bracket)) {
		return "all";
	}
	return isMinor(bracket) ? "open-games" : "question";
}
