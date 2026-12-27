// What the website's components need from the launcher (#677). Their API
// calls go through the `site_api` command (src-tauri/src/site_api.rs) as the
// launcher's signed-in account: the window has no network of its own and
// never sees the session. The answer is handed back as a `Response`, so the
// website's client reads it like its own `fetch`.
import { setPlatform } from "@hype/site/lib/platform";
import { toast } from "sonner";

import { isBannedAnswer, noteBanned } from "../lib/ban";
import { pushUrl } from "../lib/nav-history";
import { saveChoice, savedText } from "../lib/saved-choice";
import { joinSiteServer, measuredPings } from "../lib/site-join";
import { call, errorMessage, isTauri } from "../lib/tauri";
import { bundledArt } from "../lib/web-assets";
import {
	abortable,
	type SiteAnswer,
	type SiteCall,
	toResponse,
} from "./answer";
import { feedAddress, feedStart, feedTabOf } from "./feed-address";
import { siteHref, siteOrigin } from "./links";
import { isUpload, sendUpload } from "./upload";

async function siteApi(request: SiteCall): Promise<SiteAnswer> {
	if (isTauri()) {
		const { invoke } = await import("@tauri-apps/api/core");
		return invoke<SiteAnswer>("site_api", { ...request });
	}
	if (import.meta.env.DEV) {
		const { mockSiteApi } = await import("./mock-api");
		return mockSiteApi(request);
	}
	throw new Error("Titan Launcher runs only in its app window.");
}

function send(path: string, init: RequestInit): Promise<SiteAnswer> {
	const body = init.body ?? null;
	const idempotencyKey = new Headers(init.headers).get("idempotency-key");
	const method = (init.method ?? "GET").toUpperCase();
	if (body instanceof FormData && isUpload(path, method)) {
		return sendUpload(body, idempotencyKey);
	}
	if (body !== null && typeof body !== "string") {
		throw new TypeError("The launcher sends JSON text and pictures only.");
	}
	return siteApi({ body, idempotencyKey, method, path });
}

/** The website's `fetch`, for a path on the site, through the launcher. */
export async function launcherFetch(
	path: string,
	init: RequestInit = {}
): Promise<Response> {
	let answer: SiteAnswer;
	try {
		answer = await abortable(send(path, init), init.signal);
	} catch (error) {
		if (error instanceof DOMException && error.name === "AbortError") {
			throw error;
		}
		// What `fetch` throws when the network fails: the client retries it.
		throw new TypeError(errorMessage(error), { cause: error });
	}
	if (isBannedAnswer(path, answer)) {
		noteBanned();
	}
	return toResponse(answer);
}

function signIn() {
	call("start_sign_in")
		.then(() => toast.info("Continue signing in in your browser"))
		.catch((error: unknown) => toast.error(errorMessage(error)));
}

const FEED_TAB_KEY = "feed-tab";

/** The feed opens at the tab it was left on (once, before the first page). */
export function restoreFeedTab() {
	const { href } = window.location;
	const start = feedStart(href, savedText(FEED_TAB_KEY));
	if (start) {
		window.history.replaceState(window.history.state, "", start);
	}
}

/** Once, before the first of the website's components renders. */
export function installLauncherPlatform() {
	setPlatform({
		// Few of the site's pictures are in the app: the rest come from the site.
		art: (path) => bundledArt(path) ?? siteHref(path),
		// A post with only a picture would look empty without it (#743).
		failedPicture: "retry",
		fetch: launcherFetch,
		// As Connect does: a steam:// link could open a second game.
		joinServer: joinSiteServer,
		// The window has no tabs: the browser shows the page.
		openTab: (path) => {
			call("open_site", { path }).catch((error: unknown) =>
				toast.error(errorMessage(error))
			);
		},
		// The window can't play other sites' videos: they open in the browser.
		openVideo: (url) => {
			call("open_link", { url }).catch((error: unknown) =>
				toast.error(errorMessage(error))
			);
		},
		origin: siteOrigin,
		pushUrl: (page) => {
			saveChoice(FEED_TAB_KEY, feedTabOf(page));
			pushUrl(feedAddress(window.location.href, page));
		},
		serverPings: measuredPings,
		signIn,
		// The bytes cross to Rust in one piece: there is no part of them to show.
		uploadProgress: false,
	});
}
