import { attemptFinished } from "@hype/contracts/http-client";

import { needsAgeAnswer } from "@/lib/age-required";
import { needsFullSignIn } from "@/lib/full-sign-in";

/** The API did not look at the code: the player has a step to do first. */
const notYet = (error: unknown) =>
	needsAgeAnswer(error) || needsFullSignIn(error);

/**
 * Claims the remembered invite code; true when the referral was recorded.
 * The code is forgotten once the API gave its answer, yes or no. After a lost
 * connection or a server error it stays, for the next page load to try again,
 * and so it does while the 16+ question is open (the Terms can be read before
 * it is answered) or the sign-in is the limited one from the game.
 */
export async function claimRemembered(
	send: () => Promise<unknown>,
	forget: () => void
): Promise<boolean> {
	try {
		await send();
	} catch (error) {
		if (attemptFinished(error) && !notYet(error)) {
			forget();
		}
		return false;
	}
	forget();
	return true;
}
