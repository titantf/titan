// Sign in with a one-time link sent by email (#208): the two Better Auth
// calls (packages/auth/src/plugins/email-link.ts). Same origin, so the
// session cookie it sets is first-party.
import { RequestTimeoutError } from "@hype/contracts/http-client";
import { safeReturnPage } from "@hype/contracts/return-page";

import { authFetch } from "@/lib/auth-fetch";

const TOKEN_RE = /^[A-Za-z0-9]{48}$/;

export interface EmailLinkResult {
	/** Token for /banned when the account is banned. */
	ban?: string;
	code?: string;
	message?: string;
	ok: boolean;
	/**
	 * The request was not judged (no answer, too many tries, a server error):
	 * the same one can still work.
	 */
	tryAgain?: boolean;
}

/** What to say when no answer came. */
const noAnswer = (error: unknown): string =>
	error instanceof RequestTimeoutError
		? "Titan did not answer. Try again."
		: "You look offline. Try again.";

async function post(path: string, body: unknown): Promise<EmailLinkResult> {
	try {
		const res = await authFetch(`/api/auth${path}`, {
			body: JSON.stringify(body),
			credentials: "same-origin",
			headers: { "content-type": "application/json" },
			method: "POST",
		});
		if (res.ok) {
			return { ok: true };
		}
		const error = (await res.json().catch(() => ({}))) as {
			ban?: unknown;
			code?: unknown;
			message?: unknown;
		};
		let message = typeof error.message === "string" ? error.message : undefined;
		if (res.status === 429) {
			message = "Too many tries. Wait a few minutes and try again.";
		}
		return {
			ban: typeof error.ban === "string" ? error.ban : undefined,
			code: typeof error.code === "string" ? error.code : undefined,
			message,
			ok: false,
			tryAgain: res.status === 429 || res.status >= 500,
		};
	} catch (error) {
		return { message: noAnswer(error), ok: false, tryAgain: true };
	}
}

/**
 * Ask for a link; the answer is the same whether or not the address has an
 * account. The link goes back to `callbackURL` when that is a page here.
 */
export const requestEmailLink = (email: string, callbackURL?: string) =>
	post("/sign-in/email-link", {
		callbackURL: safeReturnPage(callbackURL),
		email,
	});

/**
 * What the emailed link holds in its fragment: the token (null when it is not
 * one) and the page to go back to, checked again because anyone can write it.
 */
export function readEmailLink(hash: string): {
	returnTo: string | undefined;
	token: string | null;
} {
	const params = new URLSearchParams(hash.slice(1));
	const token = params.get("t");
	return {
		returnTo: safeReturnPage(params.get("to")),
		token: token && TOKEN_RE.test(token) ? token : null,
	};
}

/** Use up the link's token and sign this browser in. */
export const redeemEmailLink = (token: string) =>
	post("/sign-in/email-link/verify", { token });
