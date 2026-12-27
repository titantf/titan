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

/** The same for this browser: the session goes into its cookie, or it throws. */
export async function signInHere(
	ctx: Ctx,
	userId: string,
	steamId: string
): Promise<void> {
	const signedIn = await createSteamSession(ctx, userId, steamId);
	if (!signedIn) {
		throw new Error("the account changed its Steam account meanwhile");
	}
	await setSessionCookie(ctx, signedIn, false);
}
