// Where a view of a post or profile comes from (#924): the page of the site
// it was opened from, or on the first page of a visit the way in. Kept in the
// open tab only. The rules are in @hype/contracts/profile-insight-rules.
import {
	VIEW_FROM_PARAM,
	type VisitStart,
	viewSource,
} from "@hype/contracts/profile-insight-rules";
import type { ProfileViewSource } from "@hype/contracts/profile-insights";

import { api } from "@/lib/api-client";

const POST_PAGE = /^\/activity\/(?:reply\/)?[a-f\d]{24}/u;

let current: string | null = null;
let previous: string | null = null;
let start: VisitStart | null = null;

/** The host that linked to the site; null for none and for the site itself. */
function referrerHost(): string | null {
	try {
		const { host } = new URL(document.referrer);
		return host === window.location.host ? null : host;
	} catch {
		return null;
	}
}

/** The site moved to `path` (or its first page opened). */
export function notePath(path: string): void {
	start ??= {
		from: new URLSearchParams(window.location.search).get(VIEW_FROM_PARAM),
		referrer: referrerHost(),
	};
	if (path !== current) {
		previous = current;
		current = path;
	}
}

function shell(): "game" | "launcher" | null {
	if (document.documentElement.hasAttribute("data-ingame")) {
		return "game";
	}
	return document.querySelector("[data-launcher]") ? "launcher" : null;
}

const sourceFrom = (path: string | null): ProfileViewSource =>
	viewSource({
		path,
		shell: shell(),
		start: start ?? { from: null, referrer: null },
	});

/** Where the page on screen was opened from. */
export const pageSource = (): ProfileViewSource => sourceFrom(previous);

/** Where a post on screen is seen: on its own page, where that came from. */
export const postSource = (): ProfileViewSource =>
	POST_PAGE.test(window.location.pathname)
		? pageSource()
		: sourceFrom(window.location.pathname);

/** Sends a count. Best effort: nothing waits for it or shows its failure. */
export function sendCount(path: string, body?: unknown): void {
	// keepalive: a count made just before leaving the page still arrives.
	api
		.post(path, body, { idempotencyKey: false, keepalive: true })
		.catch(() => undefined);
}

/** The link of a post or reply was copied. */
export const countShare = (postId: string): void =>
	sendCount(`/api/social/posts/${postId}/share`);
