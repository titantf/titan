import { type AgeBracket, isAdult, isMinor } from "@hype/contracts/age";

/**
 * What the arcade age gate shows (arcade-age-gate.tsx):
 * - `page`: the page itself;
 * - `page-confirmed`: the Arcade landing for a confirmed player, with a line
 *   above it that says so (the game sends players here to confirm);
 * - `page-with-sign-in`: the Arcade landing for a signed-out visitor, with the
 *   "Sign in with Steam to confirm you're 18+" card above it (the in-game
 *   message sends players to titan.tf/arcade to confirm);
 * - `question`: the 18+ question instead of the page;
 * - `nothing`: an under-18 player (the layout answers 404 before this).
 */
export type ArcadeGateView =
	| "nothing"
	| "page"
	| "page-confirmed"
	| "page-with-sign-in"
	| "question";

export function arcadeGateView(
	me: { age?: { bracket?: AgeBracket | null } | null } | null | undefined,
	pathname: string
): ArcadeGateView {
	if (pathname.endsWith("/fair")) {
		return "page";
	}
	// `null` is signed out; `undefined` is still loading (useMe).
	if (me === null) {
		return pathname === "/arcade" ? "page-with-sign-in" : "page";
	}
	if (!me) {
		return "page";
	}
	const bracket = me.age?.bracket ?? null;
	if (isAdult(bracket)) {
		return pathname === "/arcade" ? "page-confirmed" : "page";
	}
	return isMinor(bracket) ? "nothing" : "question";
}
