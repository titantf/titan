/**
 * How a Steam sign-in from an app (Titan Launcher, the titan.tf app) ends in
 * the browser (#832). Every ending is our own page, which hands the result on
 * to the app: a bare custom-scheme redirect left the tab on Steam's page, and
 * the confirm page's Cancel was a bare deep link that left the code usable.
 */
import type { GenericEndpointContext } from "@better-auth/core";
import { generateRandomString } from "better-auth/crypto";
import {
	type NativeResult,
	nativeResultPage,
	schemeOf,
} from "./steam-confirm-page";
import { isLoopbackCallback } from "./steam-loopback";

type Ctx = GenericEndpointContext;

/** The one-time code an app trades for a session (PKCE). */
export const CODE_PREFIX = "steam-desktop-code:";
export const CODE_RE = /^[A-Za-z0-9]{48}$/;
/** The confirm page's Cancel link: voids the code and tells the app. */
const CANCEL_PREFIX = "steam-desktop-cancel:";
const CANCEL_TTL_SECONDS = 600;

/** What the confirm page's Cancel link voids, and where it tells the app. */
interface StoredCancel {
	code: string;
	errorCallbackURL: string;
}

/**
 * True for native deep links (`hype:`, `titan-desktop:`, `exp:` …): every
 * scheme other than http(s). These must use the PKCE code exchange.
 */
export function isCustomScheme(url: string): boolean {
	const scheme = schemeOf(url);
	return scheme !== null && scheme !== "http:" && scheme !== "https:";
}

/**
 * Callbacks that need the PKCE code exchange and get the code only after the
 * user confirms: custom schemes and the portable launcher's loopback port
 * (steam-loopback.ts). Any local app can listen on a port, as any app can
 * claim a scheme (RFC 8252 §8.6).
 */
export const isNativeCallback = (url: string): boolean =>
	isCustomScheme(url) || isLoopbackCallback(url);

/** Appends query parameters to a (possibly custom-scheme) URL, keeping its query. */
export function withParams(
	url: string,
	params: Record<string, string>
): string {
	const target = new URL(url);
	for (const [key, value] of Object.entries(params)) {
		target.searchParams.set(key, value);
	}
	return target.toString();
}

/** The page a native sign-in ends on for an error code. */
function nativeResult(
	ctx: Ctx,
	code: string,
	extra: Record<string, string>
): NativeResult {
	if (code === "access_denied") {
		return { kind: "cancelled" };
	}
	if (code === "banned_user" && extra.ban) {
		const banURL = new URL("/banned", ctx.context.baseURL);
		banURL.searchParams.set("ban", extra.ban);
		return { banURL: banURL.toString(), kind: "banned" };
	}
	if (code === "account_moved") {
		return { kind: "moved" };
	}
	return {
		kind: "failed",
		reason: code === "steam_verification_failed" ? "steam" : "ours",
	};
}

/** Our page for an error, handing `appURL` (with `?error=`) on to the app. */
export const nativeErrorPage = (
	ctx: Ctx,
	appURL: string,
	code: string,
	extra: Record<string, string>
) => nativeResultPage({ appURL, result: nativeResult(ctx, code, extra) });

/** Keeps what the confirm page's Cancel voids; returns the link's id. */
export async function storeCancel(
	ctx: Ctx,
	code: string,
	errorCallbackURL: string
): Promise<string> {
	const cancel = generateRandomString(48, "a-z", "A-Z", "0-9");
	const value: StoredCancel = { code, errorCallbackURL };
	await ctx.context.internalAdapter.createVerificationValue({
		expiresAt: new Date(Date.now() + CANCEL_TTL_SECONDS * 1000),
		identifier: `${CANCEL_PREFIX}${cancel}`,
		value: JSON.stringify(value),
	});
	return cancel;
}

/**
 * The confirm page's Cancel: voids the one-time code, so Continue on that
 * page can no longer sign in, and ends on the "cancelled" page, which tells
 * the app. A link opened twice or late only says the sign-in has ended.
 */
export async function cancelSignIn(
	ctx: Ctx,
	cancel: string
): Promise<Response> {
	const ended = () =>
		nativeResultPage({ appURL: null, result: { kind: "ended" } });
	if (!CODE_RE.test(cancel)) {
		return ended();
	}
	const verification =
		await ctx.context.internalAdapter.consumeVerificationValue(
			`${CANCEL_PREFIX}${cancel}`
		);
	if (!verification) {
		return ended();
	}
	let stored: Partial<StoredCancel>;
	try {
		stored = JSON.parse(verification.value) as Partial<StoredCancel>;
	} catch {
		return ended();
	}
	if (typeof stored.code === "string" && CODE_RE.test(stored.code)) {
		await ctx.context.internalAdapter.consumeVerificationValue(
			`${CODE_PREFIX}${stored.code}`
		);
	}
	const url = stored.errorCallbackURL;
	if (
		!(
			typeof url === "string" &&
			(isLoopbackCallback(url) ||
				(isCustomScheme(url) &&
					ctx.context.isTrustedOrigin(url, {
						allowRelativePaths: false,
					})))
		)
	) {
		return ended();
	}
	return nativeResultPage({
		appURL: withParams(url, { error: "access_denied" }),
		result: { kind: "cancelled" },
	});
}
