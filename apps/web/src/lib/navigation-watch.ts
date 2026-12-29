/**
 * Shows that a page change is on its way (#4584). It works on <html> and not in
 * React: Next.js reports a page change inside the transition that draws the
 * next page, and what React draws there shows only when that page is ready.
 * The styles are in components/site/nav-progress.css. Until another page is
 * there, <html> also has `data-leaving`: the 3D figures of the page that is left
 * wait then (packages/tf-stage/src/leaving.ts).
 */

/** Sent by src/instrumentation-client.ts. */
export const NAVIGATE_EVENT = "titan:navigate";

export interface RouterNavigation {
	type: "push" | "replace" | "traverse";
	url: string;
}

/** A `replace` this long after a tap is the tap's work. */
const TAP_MS = 1000;
/** A page that is there sooner is not announced. */
const SAY_AFTER_MS = 500;
/** As long as the line needs to fill up and fade. */
const FADE_MS = 400;
/** The new page still shows its skeleton: look again this often. */
const LOOK_MS = 200;
/** A part that loads for longer than this has its own skeleton to show for it. */
const SKELETON_MS = 10_000;
/** Nothing is reported when a page change comes to nothing. */
const GIVE_UP_MS = 30_000;

const TAPPED = "a, button, [role='button'], [role='menuitem'], [role='tab']";
const SKELETONS =
	":is(main, [role='dialog']) :is([data-slot='skeleton'], [skullet-rect])";
/** A download, such as a calendar file or the launcher: the page stays. */
const FILE = /\.(?:[a-z\d]{2,4}|appimage)$/i;
/** Not steam://, which opens the game and leaves the page where it is. */
const WEB = /^https?:$/;

/** Whether another page takes the place of this one, not another filter. */
const opensAnother = (url: string, from: string): boolean =>
	new URL(url, from).pathname !== new URL(from).pathname;

/** Whether the router's page change is one the player waits for. */
export function isPageChange(
	{ type, url }: RouterNavigation,
	from: string,
	sinceTap: number
): boolean {
	const here = new URL(from);
	const next = new URL(url, from);
	const samePath =
		here.origin === next.origin && here.pathname === next.pathname;
	if (samePath && here.search === next.search) {
		// A jump on the page, or a step back that only closed a window.
		return type === "push" && next.hash === "";
	}
	// The address follows what is typed or scrolled to.
	return !(samePath && type === "replace") || sinceTap < TAP_MS;
}

/** What is used of the browser's `NavigateEvent`. */
export interface LeavingEvent {
	destination: { sameDocument: boolean; url: string };
	downloadRequest: string | null;
	hashChange: boolean;
	signal?: AbortSignal;
}

/** Whether the browser itself loads another page: Steam's sign-in, say. */
export function leavesPage(event: LeavingEvent): boolean {
	if (
		event.hashChange ||
		event.destination.sameDocument ||
		typeof event.downloadRequest === "string"
	) {
		return false;
	}
	const { pathname, protocol } = new URL(event.destination.url);
	return WEB.test(protocol) && !FILE.test(pathname);
}

/** A placeholder is on the part of the page the player sees. */
function showsSkeleton(): boolean {
	return [...document.querySelectorAll(SKELETONS)].some((part) => {
		const box = part.getBoundingClientRect();
		return (
			box.width > 0 &&
			box.height > 0 &&
			box.bottom > 0 &&
			box.right > 0 &&
			box.top < window.innerHeight &&
			box.left < window.innerWidth
		);
	});
}

export interface NavigationWatcher {
	/** The page of this page change is drawn. */
	arrived: (id: number) => void;
	stop: () => void;
}

export function watchNavigation({
	announce,
	started,
}: {
	/** The page has been loading for a while, or no longer is. */
	announce: (loading: boolean) => void;
	/** Runs in the transition of page change `id`. */
	started: (id: number) => void;
}): NavigationWatcher {
	const root = document.documentElement;
	const listening = new AbortController();
	const { signal } = listening;
	let id = 0;
	let place = window.location.href;
	let tap: { at: number; on: Element | null } = { at: -TAP_MS, on: null };
	let pending: Element | null = null;
	let timers: number[] = [];

	const later = (run: () => void, ms: number) => {
		timers.push(window.setTimeout(run, ms));
	};
	const settle = () => {
		for (const timer of timers) {
			window.clearTimeout(timer);
		}
		timers = [];
		pending?.removeAttribute("data-nav-pending");
		pending = null;
		delete root.dataset.leaving;
	};
	const clear = () => {
		settle();
		delete root.dataset.navigating;
		announce(false);
	};
	const finish = () => {
		settle();
		place = window.location.href;
		root.dataset.navigating = "done";
		announce(false);
		later(clear, FADE_MS);
	};
	const start = (isLeft: boolean) => {
		settle();
		id += 1;
		if (root.dataset.navigating === "done") {
			// The line begins at its start again, not where the last one ended.
			delete root.dataset.navigating;
			root.getBoundingClientRect();
		}
		root.dataset.navigating = "run";
		if (isLeft) {
			root.dataset.leaving = "";
		}
		if (performance.now() - tap.at < TAP_MS) {
			pending = tap.on;
			pending?.setAttribute("data-nav-pending", "");
		}
		later(() => announce(true), SAY_AFTER_MS);
		later(finish, GIVE_UP_MS);
		return id;
	};

	window.addEventListener(
		"click",
		(event) => {
			const on = event.target instanceof Element ? event.target : null;
			tap = { at: performance.now(), on: on?.closest(TAPPED) ?? null };
			place = window.location.href;
		},
		{ capture: true, signal }
	);
	window.addEventListener(
		NAVIGATE_EVENT,
		(event) => {
			const { detail } = event as CustomEvent<RouterNavigation>;
			// Back and Forward have changed the address already.
			const from = detail.type === "traverse" ? place : window.location.href;
			if (isPageChange(detail, from, performance.now() - tap.at)) {
				started(start(opensAnother(detail.url, from)));
			}
		},
		{ signal }
	);
	// Safari before 26.2 has no `navigation`: there only the router's pages show.
	const { navigation } = window as unknown as { navigation?: EventTarget };
	navigation?.addEventListener(
		"navigate",
		(event) => {
			const leaving = event as unknown as LeavingEvent;
			if (leavesPage(leaving)) {
				const mine = start(true);
				leaving.signal?.addEventListener("abort", () => {
					if (mine === id) {
						finish();
					}
				});
			}
		},
		{ signal }
	);
	// Back to a page the browser kept as it was left: with its line running.
	window.addEventListener(
		"pageshow",
		(event) => {
			if (event.persisted) {
				clear();
			}
		},
		{ signal }
	);

	return {
		arrived: (arrivedId) => {
			if (arrivedId !== id || root.dataset.navigating !== "run") {
				return;
			}
			delete root.dataset.leaving;
			const since = performance.now();
			const look = () => {
				if (showsSkeleton() && performance.now() - since < SKELETON_MS) {
					later(look, LOOK_MS);
				} else {
					finish();
				}
			};
			look();
		},
		stop: () => {
			listening.abort();
			clear();
		},
	};
}
