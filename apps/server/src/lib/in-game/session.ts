// The in-game session inside a route handler (#1561). Most routes never ask:
// ./decision.ts lets a request in or refuses it before the handler runs. These
// are for a route that works in game except for one field.
import { type AppContext, HttpError, MOTD_SCOPE } from "../http";

/** The player signed in from the game, not with the normal Steam sign-in. */
export const isInGame = (c: AppContext): boolean =>
	(c.get("session") as { scope?: string | null } | null)?.scope === MOTD_SCOPE;

/**
 * Refuses an in-game session when this request needs the normal Steam sign-in
 * (`needed`), with the answer every refused route gives: 403 `SCOPE`.
 */
export function needsSteamSignIn(c: AppContext, needed: boolean): void {
	if (needed && isInGame(c)) {
		throw new HttpError(403, "SCOPE", "Sign in with Steam for full access");
	}
}
