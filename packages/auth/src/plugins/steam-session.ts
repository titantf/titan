// The session a Steam sign-in ends in. The user is found by SteamID64 and the
// session is made by user id, a moment or (for a one-time code) up to a minute
// later. A staff member can give the account to another Steam account in
// between (#246), so who holds it is read once more after the session exists.
//
// Why after: a move ends every session once it is committed. A session written
// before that is deleted by the move; one written later is seen here, because
// the user already names the other SteamID64. Until this returns a session its
// token has not left the server.
import { APIError } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";

import { isBanned, type LinkUser } from "./email-link";
import type { Ctx } from "./steam-state";
import type { SteamUser } from "./steam-user";

/**
 * Refuse a banned account before an app gets its one-time code, so the browser
 * shows the ban. Read again: the sign-in may have just copied the ban over.
 */
export async function refuseBanned(ctx: Ctx, userId: string): Promise<void> {
	const user = (await ctx.context.internalAdapter.findUserById(
		userId
	)) as LinkUser | null;
	if (user && isBanned(user)) {
		throw APIError.from("FORBIDDEN", {
			code: "BANNED_USER",
			message: "This account is banned.",
		});
	}
}

/** Make a session for `userId`, or null when `steamId` no longer holds it. */
export async function createSteamSession(
	ctx: Ctx,
	userId: string,
	steamId: string
) {
	const { internalAdapter } = ctx.context;
	const session = await internalAdapter.createSession(userId);
	const user = (await internalAdapter.findUserById(userId)) as SteamUser | null;
	if (user?.steamId === steamId) {
		return { session, user };
	}
	await internalAdapter.deleteSession(session.token);
	return null;
}

/** A player signed in again in a browser that still held their session. */
export interface SessionMove {
	from: string;
	to: string;
	userId: string;
}

/** Takes what belongs to the browser along to its new session. */
export type MoveSession = (move: SessionMove) => Promise<void>;

/**
 * Sessions a browser made. Titan Launcher lends its own session to the pages
 * it shows (./launcher-web), so that one stays when such a page signs in again.
 */
const BROWSER_RE = /^Mozilla\//;

/** The session in this browser's cookie, when it is the same player's. */
async function heldSession(ctx: Ctx, userId: string) {
	const { authCookies, internalAdapter, secret } = ctx.context;
	const token = await ctx.getSignedCookie(
		authCookies.sessionToken.name,
		secret
	);
	const held = token ? await internalAdapter.findSession(token) : null;
	return held &&
		held.session.userId === userId &&
		BROWSER_RE.test(held.session.userAgent ?? "")
		? held.session
		: null;
}

/**
 * Ends the session this browser held before, so signing in again does not
 * leave it behind in the player's list of devices (#5813). The sign-in stands
 * whatever happens here.
 */
async function endHeldSession(
	ctx: Ctx,
	next: { id: string; userId: string },
	moveSession: MoveSession | undefined
): Promise<void> {
	try {
		const held = await heldSession(ctx, next.userId);
		if (!held || held.id === next.id) {
			return;
		}
		await moveSession?.({ from: held.id, to: next.id, userId: next.userId });
		await ctx.context.internalAdapter.deleteSession(held.token);
	} catch (error) {
		ctx.context.logger.error("ending the previous session failed", error);
	}
}

/** The same for this browser: the session goes into its cookie, or it throws. */
export async function signInHere(
	ctx: Ctx,
	userId: string,
	steamId: string,
	moveSession?: MoveSession
): Promise<void> {
	const signedIn = await createSteamSession(ctx, userId, steamId);
	if (!signedIn) {
		throw new Error("the account changed its Steam account meanwhile");
	}
	await setSessionCookie(ctx, signedIn, false);
	await endHeldSession(ctx, signedIn.session, moveSession);
}
