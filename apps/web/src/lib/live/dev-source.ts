/**
 * Development-only stand-in for `GET /api/live`, for screenshots and manual
 * checks before the server route exists. Never used in production: the
 * caller reads it only behind `process.env.NODE_ENV !== "production"`,
 * which the build replaces, and it is off unless turned on per browser:
 *
 *   localStorage.setItem("hype.live.dev", "1")   // then reload
 *   window.dispatchEvent(new CustomEvent("hype-live-dev",
 *     { detail: [{ topic: "servers" }] }))       // send hints
 *
 * It answers `ready` (all scopes, not resumed) and relays the hints given.
 */
import type { LiveHint, LiveStreamEvents } from "@hype/contracts/live";

import type { EventSourceLike } from "./connection";

export const LIVE_DEV_STORAGE_KEY = "hype.live.dev";
export const LIVE_DEV_EVENT = "hype-live-dev";

const OPEN = 1;
const CLOSED = 2;

/** True when this browser asked for the fake stream. */
export function devLiveSourceEnabled(): boolean {
	try {
		return window.localStorage.getItem(LIVE_DEV_STORAGE_KEY) === "1";
	} catch {
		return false;
	}
}

export function openDevLiveSource(): EventSourceLike {
	const target = new EventTarget();
	let readyState = OPEN;
	let sequence = 0;
	const emit = <K extends keyof LiveStreamEvents>(
		name: K,
		data: LiveStreamEvents[K]
	) => {
		if (readyState === CLOSED) {
			return;
		}
		sequence += 1;
		target.dispatchEvent(
			new MessageEvent(name, {
				data: JSON.stringify(data),
				lastEventId: `dev-${sequence}`,
			})
		);
	};
	const onHints = (event: Event) => {
		const hints = (event as CustomEvent<LiveHint[]>).detail;
		if (Array.isArray(hints)) {
			emit("hints", { hints });
		}
	};
	window.addEventListener(LIVE_DEV_EVENT, onHints);
	const ready = setTimeout(
		() =>
			emit("ready", {
				live: "dev-0",
				resumed: false,
				scopes: ["public", "own", "admin"],
			}),
		0
	);
	return {
		addEventListener: (type, listener) =>
			target.addEventListener(type, listener),
		close() {
			readyState = CLOSED;
			clearTimeout(ready);
			window.removeEventListener(LIVE_DEV_EVENT, onHints);
		},
		get readyState() {
			return readyState;
		},
	};
}
