/**
 * A bet without an answer may already stand on the server. Sent again as it
 * was, it is never paid twice: the Idempotency-Key is the same. With one coin
 * more or less it is another bet, and the server pays it on top of the first
 * one (#6528). So the slip stays as it is until an answer comes.
 */
import {
	attemptFinished,
	isApiError,
	outcomeUncertain,
} from "@hype/contracts/http-client";

/** What a mutation says about the request it sent last. */
interface Sent<Body> {
	error: unknown;
	variables: Body | undefined;
}

/** The request that must be sent again as it was, or null. */
export function unansweredOf<Body>({
	error,
	variables,
}: Sent<Body>): Body | null {
	const open = error && outcomeUncertain(error) && !attemptFinished(error);
	return open ? (variables ?? null) : null;
}

/** The same for a bet on round `round`. A bet on a later round is a new one. */
export function unansweredBet<Body extends { round: number }>(
	sent: Sent<Body>,
	round: number
): Body | null {
	const bet = unansweredOf(sent);
	return bet?.round === round ? bet : null;
}

/** The first try was paid, only its answer is gone: the slip is done. */
export const alreadyPaid = (error: unknown): boolean =>
	isApiError(error) && error.code === "IDEMPOTENT_REPLAY_UNAVAILABLE";
