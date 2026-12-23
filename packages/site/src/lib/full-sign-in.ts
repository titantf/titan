/**
 * The way on for a player signed in from the game (#1561). That sign-in is
 * limited: what needs the normal Steam sign-in is answered 403 `SCOPE`. Such
 * an answer is not a failure, so no page shows an error with Retry for it:
 * one plain line and one "Continue with Steam" button back to the same page.
 *
 * The shared pieces do this, so pages need nothing of their own:
 *   - lib/api-client.ts throws {@link FullSignInError} for it;
 *   - `QueryError` (components/site/query-state.tsx) and the error
 *     boundaries draw the button;
 *   - lib/toast.ts puts it on every error toast that carries the line.
 */
import { ApiError } from "@hype/contracts/http-client";

import { platform } from "@/lib/platform";
import { currentPath, steamSignInUrl } from "@/lib/steam-sign-in";

/** The API's `error.code` for an action the in-game sign-in may not do. */
export const SCOPE_CODE = "SCOPE";
/** `digest` of the error: Next hands a preset one to the client's boundary. */
export const FULL_SIGN_IN_DIGEST = "TITAN_FULL_SIGN_IN";
export const FULL_SIGN_IN_LINE = "This needs your normal Steam sign-in.";
export const FULL_SIGN_IN_LABEL = "Continue with Steam";
/** One toast id, so a burst of refusals shows one message. */
export const FULL_SIGN_IN_TOAST_ID = "full-sign-in";

/**
 * A refusal the normal Steam sign-in lifts. An ApiError (403 `SCOPE`), so
 * callers that branch on ApiError keep working; every place that shows
 * `error.message` shows the plain line.
 */
export class FullSignInError extends ApiError {
	readonly digest = FULL_SIGN_IN_DIGEST;
	constructor(from?: ApiError) {
		super(403, SCOPE_CODE, FULL_SIGN_IN_LINE, from?.details, from?.requestId);
		this.name = "FullSignInError";
	}
}

/** Where the code can be: on the error, or in the API's body inside it. */
interface Refusal {
	code?: unknown;
	digest?: unknown;
	error?: { code?: unknown } | null;
}

/**
 * True for the API's 403 `SCOPE`: the error itself, the one a server page
 * threw (only its digest reaches the browser), or the error the Better Auth
 * client returns, which holds the API's body (`{ error: { code } }`).
 */
export function needsFullSignIn(error: unknown): boolean {
	if (!error || typeof error !== "object") {
		return false;
	}
	const { code, digest, error: body } = error as Refusal;
	return (
		digest === FULL_SIGN_IN_DIGEST ||
		code === SCOPE_CODE ||
		body?.code === SCOPE_CODE
	);
}

/** `error` as a {@link FullSignInError} when it is that refusal, else unchanged. */
export const asFullSignIn = (error: unknown): unknown =>
	error instanceof ApiError &&
	!(error instanceof FullSignInError) &&
	needsFullSignIn(error)
		? new FullSignInError(error)
		: error;

/**
 * The normal Steam sign-in, in this window, back to this page (or to the
 * `callbackURL` of `url`). It replaces the limited one; a player who cancels
 * at Steam stays signed in from the game.
 */
export const continueWithSteam = (
	url: string = steamSignInUrl(currentPath())
): void => platform().signIn(url);
