/**
 * A Discord or GitHub link that comes back in another browser (#786).
 *
 * Better Auth ties a link to the browser that started it: the callback must
 * carry the signed `state` cookie that `POST /link-social` set. Titan Desktop
 * shows titan.tf in its own window but opens Discord in the player's browser,
 * and Discord's phone app hands the approval to the phone's default browser,
 * so those callbacks came back with no cookie at all and every such link
 * ended in `state_security_mismatch` ("Linking didn't finish").
 *
 * The cookie proves "same browser". This accepts "same titan.tf account"
 * instead: when the browser that came back is signed in as the player who
 * started the link, the callback goes on as if it carried the cookie. A
 * browser that is not signed in is sent to sign in with Steam and then back
 * to the same callback (the server half of the state lives 10 minutes).
 * Someone else's browser never finishes it: it is signed in as another
 * player (sent back with `link_other_account`) or has to sign in as one.
 *
 * A link cancelled at the provider (`?error=` instead of a code) has nothing
 * to finish: any browser goes back to where the link started and is told so.
 */
import { LINKED_PROVIDERS, type LinkedProvider } from "@hype/auth";
import { log } from "evlog";

const CALLBACK_PREFIX = "/api/auth/callback/";
/** Better Auth's verification key for a database-stored OAuth state. */
const STATE_KEY_PREFIX = "auth-state:";
/** Better Auth's states are 32 characters; anything far longer is not one. */
const MAX_STATE_LENGTH = 128;
const LOGIN_PATH = "/login";
/** Better Auth's own error page, which the site sends to the home page. */
const AUTH_ERROR_PATH = "/api/auth/error";
/** Says why a link failed (`?error=`) when its own page is not known. */
const CONNECTIONS_PATH = "/settings/connections";
/** Longest provider error code passed on. */
const MAX_ERROR_LENGTH = 64;
export const OTHER_ACCOUNT_ERROR = "link_other_account";

/** The parts of Better Auth's context this needs. */
export interface LinkResumeAuth {
	$context: Promise<{
		createAuthCookie: (name: string) => { name: string };
		internalAdapter: {
			findVerificationValue: (
				identifier: string
			) => Promise<{ expiresAt: Date; value: string } | null>;
		};
		secret: string;
	}>;
}

export type LinkResume =
	/** Not a cross-browser link callback: Better Auth answers as usual. */
	| { kind: "pass" }
	/** Same player: hand Better Auth this request (state cookie added). */
	| { kind: "resume"; provider: LinkedProvider; request: Request }
	/** Sign in first, a different player is signed in here, or cancelled. */
	| {
			kind: "redirect";
			location: string;
			provider: LinkedProvider;
			reason: "sign_in" | "other_account" | "provider_error";
	  };

const PASS: LinkResume = { kind: "pass" };

interface StoredState {
	errorURL?: unknown;
	link?: { userId?: unknown };
}

function providerOf(path: string): LinkedProvider | null {
	if (!path.startsWith(CALLBACK_PREFIX)) {
		return null;
	}
	const id = path.slice(CALLBACK_PREFIX.length);
	return LINKED_PROVIDERS.find((p) => p === id) ?? null;
}

/** The cookie value Better Auth's `setSignedCookie` writes (better-call). */
async function signedCookieValue(value: string, secret: string) {
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ hash: "SHA-256", name: "HMAC" },
		false,
		["sign"]
	);
	const signature = await crypto.subtle.sign(
		"HMAC",
		key,
		new TextEncoder().encode(value)
	);
	const base64 = btoa(String.fromCharCode(...new Uint8Array(signature)));
	return encodeURIComponent(`${value}.${base64}`);
}

/** `target` with `?error=<code>`; relative stays relative. */
function withError(target: string, code: string): string {
	const base = "https://titan.invalid";
	const url = new URL(target, base);
	url.searchParams.set("error", code);
	return url.origin === base
		? `${url.pathname}${url.search}${url.hash}`
		: url.toString();
}

/**
 * What to do with a callback request before Better Auth sees it.
 * `userId` is the full (not in-game scoped) session's player, if any.
 */
export async function resumeLinkCallback(
	request: Request,
	userId: string | undefined,
	auth: LinkResumeAuth
): Promise<LinkResume> {
	if (request.method !== "GET") {
		return PASS;
	}
	const url = new URL(request.url);
	const provider = providerOf(url.pathname);
	const state = url.searchParams.get("state");
	// Set when the player cancelled or the provider failed.
	const failure = url.searchParams.get("error");
	if (
		!(provider && state && (failure || url.searchParams.get("code"))) ||
		state.length > MAX_STATE_LENGTH
	) {
		return PASS;
	}
	const context = await auth.$context;
	const cookieName = context.createAuthCookie("state").name;
	const row = await context.internalAdapter.findVerificationValue(
		`${STATE_KEY_PREFIX}${state}`
	);
	if (!row || row.expiresAt.getTime() < Date.now()) {
		return PASS;
	}
	let stored: StoredState;
	try {
		stored = JSON.parse(row.value) as StoredState;
	} catch {
		return PASS;
	}
	const owner = stored.link?.userId;
	if (typeof owner !== "string" || owner.length === 0) {
		return PASS;
	}
	const cookies = (request.headers.get("cookie") ?? "")
		.split(";")
		.map((part) => part.trim())
		.filter(Boolean);
	if (userId === owner) {
		// Any state cookie here belongs to another try of this player: this
		// callback's own state replaces it.
		const signed = await signedCookieValue(state, context.secret);
		const headers = new Headers(request.headers);
		headers.set(
			"cookie",
			[
				...cookies.filter((part) => !part.startsWith(`${cookieName}=`)),
				`${cookieName}=${signed}`,
			].join("; ")
		);
		return {
			kind: "resume",
			provider,
			request: new Request(request, { headers }),
		};
	}
	// The browser that started the link: Better Auth checks it as usual.
	if (cookies.some((part) => part.startsWith(`${cookieName}=`))) {
		return PASS;
	}
	// Validated by Better Auth when the link started.
	const errorURL = typeof stored.errorURL === "string" ? stored.errorURL : "/";
	if (failure) {
		return {
			kind: "redirect",
			location: withError(errorURL, failure.slice(0, MAX_ERROR_LENGTH)),
			provider,
			reason: "provider_error",
		};
	}
	if (!userId) {
		const back = `${url.pathname}${url.search}`;
		return {
			kind: "redirect",
			location: `${LOGIN_PATH}?${new URLSearchParams({ callbackURL: back })}`,
			provider,
			reason: "sign_in",
		};
	}
	return {
		kind: "redirect",
		location: withError(errorURL, OTHER_ACCOUNT_ERROR),
		provider,
		reason: "other_account",
	};
}

/**
 * An expired or already used attempt no longer knows the page it started on,
 * so Better Auth answers with its own error page. Send the player to
 * Connections instead, with the same `?error=`. Not done with
 * `onAPIError.errorURL`: Login with Titan's errors use that too.
 */
function toConnections(request: Request, response: Response): Response {
	const location = response.headers.get("location");
	if (!(location && providerOf(new URL(request.url).pathname))) {
		return response;
	}
	const target = new URL(location, request.url);
	if (target.pathname !== AUTH_ERROR_PATH) {
		return response;
	}
	const headers = new Headers(response.headers);
	headers.set("location", `${CONNECTIONS_PATH}${target.search}`);
	return new Response(null, { headers, status: response.status });
}

/**
 * Hands `request` to `handle` (Better Auth), with the state cookie added for
 * a link the same player finishes elsewhere, or answers the redirect itself.
 */
export async function withLinkResume(
	request: Request,
	userId: string | undefined,
	auth: LinkResumeAuth,
	handle: (request: Request) => Promise<Response>
): Promise<Response> {
	const resume = await resumeLinkCallback(request, userId, auth);
	if (resume.kind === "pass") {
		return toConnections(request, await handle(request));
	}
	log.info({
		action: "auth.link_resume",
		provider: resume.provider,
		reason: resume.kind === "resume" ? "same_player" : resume.reason,
		userId: userId ?? null,
	});
	if (resume.kind === "resume") {
		return toConnections(request, await handle(resume.request));
	}
	return new Response(null, {
		headers: { location: resume.location },
		status: 302,
	});
}
