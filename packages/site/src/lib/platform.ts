/**
 * What the shared pages (the feed, its composer and comments) need from the
 * app around them. The website uses the browser's own; Titan Desktop draws the
 * same feed in its own window, where requests go through the launcher and a
 * page never leaves the window, so it sets its own at startup.
 */

/** `fetch` for a path on the site, such as `/api/social/feed`. */
export type SiteFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface Platform {
	/** The address of a picture of the site's own, from its path. */
	art: (path: string) => string;
	/**
	 * A picture in a post that can't load: `hide` takes it out (the website,
	 * where many old posts link expired uploads), `retry` puts a retry button in
	 * its place.
	 */
	failedPicture: "hide" | "retry";
	fetch: SiteFetch;
	/**
	 * The page may ask the GIF provider itself (#239). Titan Desktop's window
	 * reaches nothing but the launcher, so it shows no GIF button.
	 */
	gifs?: boolean;
	/**
	 * Goes to a server titan.tf keeps a place on, from its steam://connect link.
	 * Titan Desktop joins in the game that runs, or starts it.
	 */
	joinServer: (connectUrl: string) => void;
	/**
	 * Opens a page of the site in a new tab. Not set where the browser does that
	 * itself (the website).
	 */
	openTab?: (path: string) => void;
	/**
	 * Opens a video's page. Null where players run in the page (the website);
	 * set where they can't, so a press on a video goes there instead.
	 */
	openVideo: ((url: string) => void) | null;
	/** The site's address, for links people copy. */
	origin: () => string;
	/**
	 * Puts an address in the history without leaving the page (a tab of it):
	 * `usePathname` follows, and Back returns.
	 */
	pushUrl: (href: string) => void;
	/**
	 * The player's ping to our servers in ms, by server id, where the app
	 * measures it itself. The website times its ping points (lib/ping).
	 */
	serverPings?: () => Promise<Record<string, number>>;
	/** Goes to a sign-in address (`steamSignInUrl`). */
	signIn: (url: string) => void;
	/**
	 * False where a request can't say how much of it was sent (Titan Desktop):
	 * an upload then shows only that it is under way.
	 */
	uploadProgress?: boolean;
}

const site: Platform = {
	art: (path) => path,
	failedPicture: "hide",
	// Looked up on each call, so a test can stand in for the global.
	fetch: (path, init) => fetch(path, init),
	gifs: true,
	joinServer: (connectUrl) => {
		window.location.href = connectUrl;
	},
	openVideo: null,
	origin: () => window.location.origin,
	// Next.js keeps its own state in the entry and tells usePathname.
	pushUrl: (href) => window.history.pushState(null, "", href),
	signIn: (url) => window.location.assign(url),
};

let current = site;

export const platform = (): Platform => current;

/** Once, before the first page renders. */
export function setPlatform(next: Platform) {
	current = next;
}

/** The address of a picture of the site; a full address stays as it is. */
export const siteArt = (path: string): string =>
	path.startsWith("/") ? current.art(path) : path;

/** `fetch` of the current platform. */
export const siteFetch: SiteFetch = (path, init) => current.fetch(path, init);
