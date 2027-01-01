import { onMemoryChange, pageMemory, startPageMemory } from "./page-memory";
import { call, isTauri } from "./tauri";

/*
 * While the launcher sits in the tray or TF2 runs, Windows builds no page at
 * all (#1101, src-tauri/src/unload.rs): the window is destroyed and built
 * anew when it opens. The page tells the app where it is each time it is
 * hidden, and the new page starts there: `window.__TITAN_VIEW__` holds the
 * route (`#home`, `#content/maps`) and how far the page body was scrolled.
 */

interface SavedView {
	hash: string;
	/** What was typed and not sent (lib/page-memory.ts). */
	memory?: string;
	scroll: number;
}

declare global {
	interface Window {
		__TITAN_VIEW__?: SavedView;
	}
}

const BODY = '[data-slot="page-body"]';

/** Scroll still to give back to the first page body that mounts. */
let pendingScroll = 0;

/** Run once before the app renders. */
export function startViewRestore() {
	const saved = window.__TITAN_VIEW__;
	if (saved && !window.location.hash && saved.hash.startsWith("#")) {
		window.history.replaceState(window.history.state, "", saved.hash);
		pendingScroll = saved.scroll;
		if (saved.memory) {
			startPageMemory(saved.memory);
		}
	}
	if (!isTauri()) {
		return;
	}
	const save = () => {
		if (document.visibilityState !== "hidden") {
			return;
		}
		call("save_view", {
			hash: window.location.hash || "#home",
			memory: pageMemory(),
			scroll: document.querySelector(BODY)?.scrollTop ?? 0,
		}).catch(() => undefined);
	};
	document.addEventListener("visibilitychange", save);
	onMemoryChange(save);
}

/** How long the content may take to grow tall enough for the old scroll. */
const SCROLL_WAIT_MS = 3000;

/**
 * Gives the saved scroll back to the page body that showed it, once its
 * content is tall enough (lists arrive a moment after the page).
 */
export function restoreScroll(body: HTMLElement | null) {
	const top = pendingScroll;
	pendingScroll = 0;
	if (!body || top <= 0) {
		return;
	}
	const until = performance.now() + SCROLL_WAIT_MS;
	// The player scrolls first: theirs wins.
	let mine = true;
	const stop = () => {
		mine = false;
	};
	for (const type of ["wheel", "pointerdown", "keydown", "touchstart"]) {
		body.addEventListener(type, stop, { once: true, passive: true });
	}
	const step = () => {
		if (!mine) {
			return;
		}
		body.scrollTop = top;
		if (body.scrollTop < top - 1 && performance.now() < until) {
			requestAnimationFrame(step);
		}
	};
	step();
}
