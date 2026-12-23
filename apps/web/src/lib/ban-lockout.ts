// The ban lockout on the website (#835): a banned account sees only the ban
// page, the rules and the legal pages. The API refuses everything else with
// 403 BANNED (apps/server lib/ban-gate.ts). Pure, so bun can test it; the
// gate is components/core/ban-gate.tsx and the redirects are in lib/api.ts
// (server) and components/providers.tsx (browser).
import { BANNED_CODE } from "@hype/contracts/core";

import { ApiError } from "@/lib/api-client";

/** Where a banned account is sent. */
export const BANNED_PATH = "/banned";

/** Pages a banned account can still read. */
export const BAN_OPEN_PAGES: readonly string[] = [
	BANNED_PATH,
	"/rules",
	"/terms",
	"/privacy",
];

/** True for a page (or a page under it) that stays open during a ban. */
export const isBanOpenPage = (pathname: string): boolean =>
	BAN_OPEN_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

const BAN_TOKEN_RE = /^\d{17}\.(\d{1,12})\.[A-Za-z0-9_-]{43}$/;

/**
 * The ban token of a refused Steam sign-in (`/banned?ban=<token>`), good for
 * an hour. An expired one is dropped and reported, so the page can ask for a
 * new sign-in; the API checks the signature.
 */
export function readBanToken(
	raw: string | undefined,
	now = Date.now()
): { expired: boolean; token?: string } {
	const match = raw ? BAN_TOKEN_RE.exec(raw) : null;
	if (!match) {
		return { expired: false };
	}
	return Number(match[1]) * 1000 <= now
		? { expired: true }
		: { expired: false, token: raw };
}

/** The API's answer to a banned account: 403 with the code BANNED. */
export const isBannedError = (error: unknown): boolean =>
	error instanceof ApiError &&
	error.status === 403 &&
	error.code === BANNED_CODE;

let leaving = false;

/**
 * Browser only: a request was refused with BANNED, so the page goes to the
 * ban page with a full load. Once per page, and never from a page that stays
 * open during a ban (no loop on /banned itself). Returns whether it left.
 */
export function leaveForBanned(error: unknown): boolean {
	if (
		leaving ||
		typeof window === "undefined" ||
		!isBannedError(error) ||
		isBanOpenPage(window.location.pathname)
	) {
		return false;
	}
	leaving = true;
	window.location.assign(BANNED_PATH);
	return true;
}
