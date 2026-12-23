// Which sponsor lines a player closed on the chat page (titantf/titan#99): one
// cookie, so the server leaves a closed line out of the first HTML and the
// page does not jump after load. Pure; the hook is
// components/chat/use-sponsor-line.ts.
import type { SponsorLine } from "@hype/contracts/sponsor-lines";

import { NAV_COOKIE_MAX_AGE } from "@/lib/nav-layout";

export const CHAT_SPONSOR_COOKIE = "titan-chat-sponsor";

/** Old lines end, so only the last few closed ones matter. */
const MAX_CLOSED = 10;
const LINE_ID = /^[a-f0-9]{24}$/;

/** The closed lines' ids in a cookie value, oldest first. */
export const closedSponsorIds = (value: string | undefined): string[] =>
	(value ?? "")
		.split(".")
		.filter((id) => LINE_ID.test(id))
		.slice(-MAX_CLOSED);

/** The cookie's value in `document.cookie`. */
export function chatSponsorValueIn(cookies: string): string | undefined {
	const start = `${CHAT_SPONSOR_COOKIE}=`;
	return cookies
		.split(";")
		.map((part) => part.trim())
		.find((part) => part.startsWith(start))
		?.slice(start.length);
}

/** `line`, or null when the player closed it (`value` is the cookie's). */
export const openSponsorLine = (
	line: SponsorLine | null | undefined,
	value: string | undefined
): SponsorLine | null =>
	line && !closedSponsorIds(value).includes(line.id) ? line : null;

/** What to write to `document.cookie` when the player closes `id`. */
export function closeSponsorCookie(id: string, value?: string): string {
	const ids = [...closedSponsorIds(value).filter((other) => other !== id), id];
	return `${CHAT_SPONSOR_COOKIE}=${ids.slice(-MAX_CLOSED).join(".")}; path=/; max-age=${NAV_COOKIE_MAX_AGE}; samesite=lax`;
}
