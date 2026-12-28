// Where a player who signs in on the website was going, kept in their browser
// while Steam has them (#2226). The stored state says it too, but a return
// that comes too late or twice finds no state any more, and then the player
// lost the page they came from.
import { getSessionFromCtx } from "better-auth/api";
import { expireCookie } from "better-auth/cookies";

import { type Ctx, errorRedirect } from "./steam-state";

const RETURN_COOKIE = "steam_back";
/** Longer than the sign-in itself: this is for who comes back too late. */
const RETURN_TTL_SECONDS = 3600;
/** Both addresses together; a browser drops a cookie over 4 KB. */
const RETURN_MAX_LENGTH = 1200;

interface Return {
	/** Shows what went wrong, with a button back to the same place. */
	errorPage: string;
	page: string;
}

/** A path of this site. The API is no place to send a browser back to. */
const isPage = (value: unknown): value is string =>
	typeof value === "string" &&
	value.startsWith("/") &&
	URL.canParse(value, "https://titan.invalid") &&
	new URL(value, "https://titan.invalid").origin === "https://titan.invalid" &&
	!new URL(value, "https://titan.invalid").pathname.startsWith("/api/");

/**
 * Remembers where a sign-in on the website goes. An app's sign-in goes to the
 * app, so it only clears what an earlier one left.
 */
export async function rememberReturn(
	ctx: Ctx,
	{ errorPage, page }: Return
): Promise<void> {
	const value = JSON.stringify({ errorPage, page } satisfies Return);
	const fits = value.length <= RETURN_MAX_LENGTH;
	if (!(fits && isPage(page) && isPage(errorPage))) {
		expireCookie(ctx, ctx.context.createAuthCookie(RETURN_COOKIE));
		return;
	}
	const cookie = ctx.context.createAuthCookie(RETURN_COOKIE, {
		maxAge: RETURN_TTL_SECONDS,
	});
	await ctx.setSignedCookie(
		cookie.name,
		value,
		ctx.context.secret,
		cookie.attributes
	);
}

async function readReturn(ctx: Ctx): Promise<Return | null> {
	const { name } = ctx.context.createAuthCookie(RETURN_COOKIE);
	const value = await ctx.getSignedCookie(name, ctx.context.secret);
	if (!value) {
		return null;
	}
	try {
		const { errorPage, page } = JSON.parse(value) as Partial<Return>;
		return isPage(page) && isPage(errorPage) ? { errorPage, page } : null;
	} catch {
		return null;
	}
}

/**
 * The answer to a return from Steam that no sign-in waits for: too late, a
 * second time, or in another browser. It signs nobody in. A player who is
 * signed in here already (they pressed Back, or opened the link twice) goes
 * on to their page; anyone else reads why, with the way back kept.
 */
export async function lateReturn(ctx: Ctx, errorURL: string, code: string) {
	const going = await readReturn(ctx);
	if (going && (await getSessionFromCtx(ctx).catch(() => null))) {
		return ctx.redirect(going.page);
	}
	// A redirect is no error in the web server log, so say it here (no ids).
	ctx.context.logger.warn(`steam callback refused: ${code}`);
	return errorRedirect(ctx, going?.errorPage ?? errorURL, code);
}
