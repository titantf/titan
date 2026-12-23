// The in-game session inside a route handler (#1561). Most routes never ask:
// ./decision.ts lets a request in or refuses it before the handler runs. These
// are for a route that works in game except for one field.
import {
	type AppContext,
	HttpError,
	MOTD_SCOPE,
	withPlayerRights,
} from "../http";

/** The player signed in from the game, not with the normal Steam sign-in. */
export const isInGame = (c: AppContext): boolean =>
	(c.get("session") as { scope?: string | null } | null)?.scope === MOTD_SCOPE;

/**
 * A form's field that its GET leaves blank in game: sent back blank, it means
 * "not changed", never "clear it".
 */
export const unlessBlankInGame = (
	c: AppContext,
	sent: string | undefined
): string | undefined => (sent === "" && isInGame(c) ? undefined : sent);

/**
 * What `get-session` answers in game: whose session it is and its limits, with
 * player rights only (#1507). Not the session's token, address or browser, nor
 * the account's email: page scripts can read this answer.
 */
export const inGameSessionView = <
	S extends object,
	U extends { role?: string | null },
>(result: {
	session: S;
	user: U;
}) => ({
	session: {
		...result.session,
		ipAddress: undefined,
		token: undefined,
		userAgent: undefined,
	},
	user: { ...withPlayerRights(result.user), email: undefined },
});

/**
 * Refuses an in-game session when this request needs the normal Steam sign-in
 * (`needed`), with the answer every refused route gives: 403 `SCOPE`.
 */
export function needsSteamSignIn(c: AppContext, needed: boolean): void {
	if (needed && isInGame(c)) {
		throw new HttpError(403, "SCOPE", "Sign in with Steam for full access");
	}
}
