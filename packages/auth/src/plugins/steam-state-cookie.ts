// The Steam sign-ins this browser has open, in one signed, httpOnly cookie:
// the last few `state` values, newest first. A player can have more than one
// open, in two tabs or on the website and in the launcher, which opens the
// same browser (#3648). Each must be able to finish. A state that is not in the
// cookie was not started here.
import { expireCookie } from "better-auth/cookies";

import type { Ctx } from "./steam-state";

export const STATE_TTL_SECONDS = 600;
const STATE_COOKIE = "steam_state";
const STATE_RE = /^[A-Za-z0-9]{32}$/;
const MAX_OPEN = 5;

async function openStates(ctx: Ctx): Promise<string[]> {
	const { name } = ctx.context.createAuthCookie(STATE_COOKIE);
	const value = await ctx.getSignedCookie(name, ctx.context.secret);
	return (value || "").split(".").filter((state) => STATE_RE.test(state));
}

async function writeStates(ctx: Ctx, states: string[]): Promise<void> {
	const cookie = ctx.context.createAuthCookie(STATE_COOKIE, {
		maxAge: STATE_TTL_SECONDS,
	});
	await ctx.setSignedCookie(
		cookie.name,
		states.join("."),
		ctx.context.secret,
		cookie.attributes
	);
}

/** Binds a new sign-in to this browser, next to the ones it has open. */
export async function rememberState(ctx: Ctx, state: string): Promise<void> {
	const open = await openStates(ctx);
	await writeStates(ctx, [state, ...open].slice(0, MAX_OPEN));
}

/**
 * Takes a sign-in out of the cookie: false when this browser did not start
 * it, and then the ones it did start stay open.
 */
export async function takeState(ctx: Ctx, state: string): Promise<boolean> {
	const open = await openStates(ctx);
	if (!open.includes(state)) {
		return false;
	}
	const rest = open.filter((other) => other !== state);
	if (rest.length > 0) {
		await writeStates(ctx, rest);
	} else {
		expireCookie(ctx, ctx.context.createAuthCookie(STATE_COOKIE));
	}
	return true;
}
