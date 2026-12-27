// Whether anyone is looking at the launcher (#1101). TF2 players keep it open
// behind the game, so while it is hidden, minimised, or out of focus with TF2
// running, nothing on the page moves (index.css `data-quiet`, the seasonal
// particles) and the polled queries ask much less often or not at all.
// Back in front, the polled queries are asked again at once.
//
// Hidden and minimised come from the page's own visibility: Rust tells
// WebView2 when the window rests (src-tauri/src/rest.rs). Focus comes from the
// window, TF2 running from Steam's note (game-run.ts).
import { calmer } from "@hype/site/lib/calm-poll";
import type { QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { keys } from "./keys";
import { call, isTauri } from "./tauri";

/**
 * `active`: in front, or nothing else runs. `quiet`: out of focus while TF2
 * runs (often behind it, maybe on a second screen). `hidden`: nobody can see
 * it (tray, minimised).
 */
export type Activity = "active" | "hidden" | "quiet";

export interface Looking {
	focused: boolean;
	hidden: boolean;
	playing: boolean;
}

export function activityOf({ focused, hidden, playing }: Looking): Activity {
	if (hidden) {
		return "hidden";
	}
	return !focused && playing ? "quiet" : "active";
}

/**
 * A query's `refetchInterval` for `activity`: `often` in front; `quiet` (at
 * least that) or `false` (no polling) while out of sight behind TF2; none
 * while hidden. In low performance mode the base is longer (`calmer`).
 */
export function pollEvery(
	activity: Activity,
	often: number,
	quiet: number | false
): number | false {
	const base = calmer(often);
	if (activity === "hidden") {
		return false;
	}
	if (activity === "quiet") {
		return quiet === false ? false : Math.max(base, quiet);
	}
	return base;
}

const inBrowser = typeof document !== "undefined";
let tf2Running = false;
let current: Activity = "active";
const subscribers = new Set<() => void>();
/**
 * Another window is in front of the launcher. A window that opened behind the
 * game says that it has the focus, the page and Tauri's `isFocused` alike,
 * until somebody clicks into it once (#2734).
 */
let behind = false;

/** The player has the launcher in front of everything else. */
export const inFront = () => document.hasFocus() && !behind;

function look(): Activity {
	if (!inBrowser) {
		return "active";
	}
	return activityOf({
		focused: inFront(),
		hidden: document.visibilityState === "hidden",
		playing: tf2Running,
	});
}

function update() {
	const next = look();
	if (next !== current) {
		current = next;
		for (const notify of subscribers) {
			notify();
		}
	}
}

/** What the launcher's own window tells. */
export interface HostWindow {
	/** Windows' own answer (src-tauri/src/front.rs). */
	inFront: () => Promise<boolean>;
	onFocusChanged: (heard: () => void) => Promise<() => void>;
}

/** Behind another window, how often to ask whether that changed. */
const ASK_EVERY = 1000;

/**
 * Asks now, on every focus change and on `ask` whether the launcher is in
 * front, and again and again while it isn't: a window that counts as focused
 * hears nothing when it really gets the focus.
 */
export async function watchHost(
	host: HostWindow,
	every = ASK_EVERY
): Promise<{ ask: () => Promise<void>; stop: () => void }> {
	let last = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const ask = async () => {
		clearTimeout(timer);
		last += 1;
		const mine = last;
		const front = await host.inFront().catch(() => true);
		if (mine !== last) {
			return;
		}
		behind = !front;
		update();
		// Hidden, nobody looks; the page asks again when it is shown.
		if (behind && document.visibilityState !== "hidden") {
			timer = setTimeout(ask, every);
		}
	};
	const off = await host.onFocusChanged(ask);
	await ask();
	return {
		ask,
		stop: () => {
			last += 1;
			clearTimeout(timer);
			off();
		},
	};
}

async function watchWindow() {
	const { getCurrentWindow } = await import("@tauri-apps/api/window");
	return watchHost({
		inFront: () => call("window_in_front"),
		onFocusChanged: (heard) => getCurrentWindow().onFocusChanged(heard),
	});
}

/** Steam's note on TF2, from the one game-run poll (game-run.ts). */
export function setPlaying(next: boolean) {
	tf2Running = next;
	update();
}

function subscribe(notify: () => void) {
	if (subscribers.size === 0) {
		window.addEventListener("focus", update);
		window.addEventListener("blur", update);
		document.addEventListener("visibilitychange", update);
		current = look();
	}
	subscribers.add(notify);
	return () => {
		subscribers.delete(notify);
		if (subscribers.size === 0) {
			window.removeEventListener("focus", update);
			window.removeEventListener("blur", update);
			document.removeEventListener("visibilitychange", update);
		}
	};
}

const snapshot = () => current;

/** The same outside React; right while `useQuietPage` is mounted. */
export const activityNow = snapshot;

export const useActivity = (): Activity =>
	useSyncExternalStore(subscribe, snapshot);

/** Polled queries asked again when the launcher comes back in front. */
const POLLED = [
	keys.gameRun,
	keys.currentGame,
	keys.servers,
	keys.liveEvents,
	keys.news,
	keys.tf2Running,
];

/**
 * Back in front: asks the polled queries again, and what live hints marked old
 * meanwhile (live.ts). Each one once, whatever named it.
 */
export function catchUp(client: QueryClient): Promise<void> {
	for (const queryKey of POLLED) {
		client
			.invalidateQueries({ queryKey, refetchType: "none" })
			.catch(() => undefined);
	}
	return client.refetchQueries(
		{ predicate: (query) => query.state.isInvalidated, type: "active" },
		{ cancelRefetch: false }
	);
}

/**
 * Mount once at the app root: marks the page quiet (index.css stops every
 * animation) and, back in front, asks the polled queries again.
 */
export function useQuietPage() {
	const activity = useActivity();
	const client = useQueryClient();
	const was = useRef(activity);
	useEffect(() => {
		if (!isTauri()) {
			return;
		}
		const watching = watchWindow().catch(() => null);
		const ask = () => {
			watching.then((host) => host?.ask());
		};
		const clicked = () => {
			if (behind) {
				ask();
			}
		};
		window.addEventListener("focus", ask);
		window.addEventListener("pointerdown", clicked);
		document.addEventListener("visibilitychange", ask);
		return () => {
			window.removeEventListener("focus", ask);
			window.removeEventListener("pointerdown", clicked);
			document.removeEventListener("visibilitychange", ask);
			watching.then((host) => host?.stop());
		};
	}, []);
	useEffect(() => {
		document.documentElement.toggleAttribute(
			"data-quiet",
			activity !== "active"
		);
		if (activity === "active" && was.current !== "active") {
			catchUp(client).catch(() => undefined);
		}
		was.current = activity;
	}, [activity, client]);
}
