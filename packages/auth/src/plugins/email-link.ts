/**
 * Sign in with a one-time link sent to the player's confirmed email (#208).
 * Steam stays the only way to create an account; this only signs in to an
 * account that already confirmed its contact email (Settings → Email).
 * Staff accounts (mod, admin, root) never get a link: they sign in with Steam.
 *
 *  1. POST /api/auth/sign-in/email-link { email, callbackURL? } → always
 *     `{ status: true }`,
 *     whether or not an account has that confirmed email, answered before
 *     any lookup so neither the body nor the timing tells (no enumeration).
 *     In the background: the account with that confirmed address, if any,
 *     not banned and not staff, gets an email with a link (at most one per
 *     account every LINK_COOLDOWN_SECONDS, on top of the per-IP rate limit).
 *  2. The link opens /login/link#t=<token> (a fragment: the token never
 *     reaches a server log or a Referer). Mail scanners that open links sign
 *     nobody in: the page asks for a click, which posts
 *     POST /api/auth/sign-in/email-link/verify { token } from this origin
 *     (Better Auth's origin check), sets the session cookie and answers
 *     `{ status: true }`. The session is an ordinary one: it shows in
 *     Settings → Sessions and can be revoked there.
 *
 * The token is 48 random characters, kept only as a SHA-256 hash in the
 * verification table, used up atomically on first use and good for
 * LINK_TTL_MINUTES. A used, expired or unknown link answers 400
 * `INVALID_LINK`; a banned account answers 403 `BANNED_USER` with the same
 * `/banned` token the Steam sign-in gives.
 */

import { createHash } from "node:crypto";

import type { GenericEndpointContext } from "@better-auth/core";
import type { BetterAuthPlugin, User } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { generateRandomString } from "better-auth/crypto";
import { z } from "zod";

import { signBanToken } from "../lib/ban-token";
import { STAFF_ROLE_PATTERN } from "../role-rank";

export const EMAIL_LINK_PATH = "/sign-in/email-link";
export const EMAIL_LINK_VERIFY_PATH = "/sign-in/email-link/verify";
export const LINK_TTL_MINUTES = 15;
/** One link per account per window, whatever the IP. */
export const LINK_COOLDOWN_SECONDS = 120;
const TOKEN_PREFIX = "email-link:";
const SENT_PREFIX = "email-link-sent:";
const TOKEN_RE = /^[A-Za-z0-9]{48}$/;
const STEAM_ID_RE = /^\d{17}$/;
const ADDRESS_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type LinkUser = User & {
	banExpires?: Date | null;
	banned?: boolean | null;
	role?: string | null;
	steamId?: string | null;
};

export interface EmailLinkOptions {
	/**
	 * Runs before the session is created (copy an active Steam ban onto the
	 * user, as the Steam sign-in does). May throw to refuse the sign-in.
	 */
	beforeSignIn?: (user: LinkUser) => Promise<void>;
	/** False when the site has no mail provider: requests answer 503. */
	enabled: () => boolean;
	/** The id of the one account whose confirmed email is `email`, else null. */
	findAccount: (email: string) => Promise<string | null>;
	/**
	 * Email the link (`/login/link#t=<token>`) to that account's address.
	 * `callbackURL` is the page to go back to as the request named it: check
	 * it before it goes in the link.
	 */
	sendLink: (link: {
		callbackURL?: string | undefined;
		expiresInMinutes: number;
		token: string;
		userId: string;
	}) => Promise<void>;
}

/** Lowercased, trimmed; null for anything that is not one plain address. */
export function normalizeEmail(value: string): string | null {
	const email = value.trim().toLowerCase();
	return email.length <= 254 && ADDRESS_RE.test(email) ? email : null;
}

/** The verification identifier: the token itself is never stored. */
export const tokenIdentifier = (token: string): string =>
	`${TOKEN_PREFIX}${createHash("sha256").update(token).digest("base64url")}`;

function noStore(ctx: GenericEndpointContext) {
	ctx.setHeader("cache-control", "no-store");
	ctx.setHeader("pragma", "no-cache");
	ctx.setHeader("referrer-policy", "no-referrer");
}

export const isBanned = (user: LinkUser) =>
	user.banned === true &&
	!(user.banExpires && new Date(user.banExpires).getTime() < Date.now());

/** Staff sign in with Steam only (#208: staff are excluded). */
export const isStaff = (user: { role?: string | null }) =>
	STAFF_ROLE_PATTERN.test(user.role ?? "");

/** Step 1, after the answer: find the account and email it a link. */
async function issueLink(
	ctx: GenericEndpointContext,
	options: EmailLinkOptions,
	email: string,
	callbackURL?: string
): Promise<void> {
	const userId = await options.findAccount(email);
	if (!userId) {
		return;
	}
	const adapter = ctx.context.internalAdapter;
	const user = (await adapter.findUserById(userId)) as LinkUser | null;
	if (!user || isBanned(user) || isStaff(user)) {
		return;
	}
	const now = Date.now();
	const window = LINK_COOLDOWN_SECONDS * 1000;
	const fresh = await adapter.reserveVerificationValue({
		expiresAt: new Date(now + window),
		identifier: `${SENT_PREFIX}${userId}:${Math.floor(now / window)}`,
		value: "1",
	});
	if (!fresh) {
		return;
	}
	const token = generateRandomString(48, "a-z", "A-Z", "0-9");
	await adapter.createVerificationValue({
		expiresAt: new Date(now + LINK_TTL_MINUTES * 60_000),
		identifier: tokenIdentifier(token),
		value: JSON.stringify({ email, userId }),
	});
	await options.sendLink({
		callbackURL,
		expiresInMinutes: LINK_TTL_MINUTES,
		token,
		userId,
	});
}

const invalidLink = () =>
	new APIError("BAD_REQUEST", {
		code: "INVALID_LINK",
		message:
			"This sign-in link expired or was already used. Ask for a new one.",
	});

function readLink(value: string): { email: string; userId: string } | null {
	try {
		const { email, userId } = JSON.parse(value) as Record<string, unknown>;
		return typeof email === "string" && typeof userId === "string" && userId
			? { email, userId }
			: null;
	} catch {
		return null;
	}
}

/** Use up the link and set this browser's session cookie. */
async function signInWithToken(
	ctx: GenericEndpointContext,
	options: EmailLinkOptions,
	token: string
): Promise<void> {
	if (!TOKEN_RE.test(token)) {
		throw invalidLink();
	}
	const adapter = ctx.context.internalAdapter;
	const row = await adapter.consumeVerificationValue(tokenIdentifier(token));
	const link = row ? readLink(row.value) : null;
	const user = link
		? ((await adapter.findUserById(link.userId)) as LinkUser | null)
		: null;
	// A player made staff after the link was sent still needs Steam.
	if (!(link && user) || isStaff(user)) {
		throw invalidLink();
	}
	try {
		await options.beforeSignIn?.(user);
		const session = await adapter.createSession(user.id);
		// Looked at after the session is there, so an address taken off the
		// account a moment ago (settings, an account move) never signs in to it.
		if ((await options.findAccount(link.email)) !== user.id) {
			await adapter.deleteSession(session.token);
			throw invalidLink();
		}
		await setSessionCookie(ctx, { session, user });
	} catch (error) {
		if (error instanceof APIError && error.body?.code === "BANNED_USER") {
			const { steamId } = user;
			// biome-ignore lint/style/useErrorCause: APIError takes no cause; this ban reply replaces the original error on purpose
			throw new APIError("FORBIDDEN", {
				code: "BANNED_USER",
				message: "This account is banned.",
				...(typeof steamId === "string" && STEAM_ID_RE.test(steamId)
					? { ban: signBanToken(ctx.context.secret, steamId) }
					: {}),
			});
		}
		throw error;
	}
}

export const emailLink = (options: EmailLinkOptions) =>
	({
		endpoints: {
			/** Ask for a link; the answer is the same for every address. */
			signInEmailLink: createAuthEndpoint(
				EMAIL_LINK_PATH,
				{
					body: z.object({
						// A bad one is left out: the player still gets the link.
						callbackURL: z.string().max(500).optional().catch(undefined),
						email: z.string().max(320),
					}),
					method: "POST",
				},
				(ctx) => {
					noStore(ctx);
					if (!options.enabled()) {
						throw new APIError("SERVICE_UNAVAILABLE", {
							code: "EMAIL_DISABLED",
							message: "Email sign-in is not available right now",
						});
					}
					const email = normalizeEmail(ctx.body.email);
					if (!email) {
						throw new APIError("BAD_REQUEST", {
							code: "INVALID_EMAIL",
							message: "Enter an email address",
						});
					}
					// Not awaited: an address with an account must not answer slower.
					issueLink(ctx, options, email, ctx.body.callbackURL).catch(
						(error: unknown) => {
							ctx.context.logger.error(
								"email link sign-in: send failed",
								error
							);
						}
					);
					return Promise.resolve(ctx.json({ status: true }));
				}
			),
			/** Use up a link and sign this browser in. */
			verifyEmailLink: createAuthEndpoint(
				EMAIL_LINK_VERIFY_PATH,
				{
					body: z.object({ token: z.string().max(128) }),
					method: "POST",
				},
				async (ctx) => {
					noStore(ctx);
					await signInWithToken(ctx, options, ctx.body.token);
					return ctx.json({ status: true });
				}
			),
		},
		id: "email-link",
		// Per IP, on top of the one-link-per-account cooldown.
		rateLimit: [
			{ max: 5, pathMatcher: (p) => p === EMAIL_LINK_PATH, window: 600 },
			{ max: 10, pathMatcher: (p) => p === EMAIL_LINK_VERIFY_PATH, window: 60 },
		],
	}) satisfies BetterAuthPlugin;
