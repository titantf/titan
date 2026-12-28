/**
 * The browser's objects for the live client (`client.ts`): EventSource, Web
 * Locks, BroadcastChannel and timers, each null where the browser lacks it.
 */
import type { LiveClientOptions } from "./client";
import type { EventSourceLike, LiveStreamSink } from "./connection";
import { devLiveSourceEnabled, openDevLiveSource } from "./dev-source";
import { LIVE_CHANNEL_NAME } from "./relay";

function streamOpener(): ((url: string) => EventSourceLike) | null {
	if (
		process.env.NODE_ENV !== "production" &&
		typeof window !== "undefined" &&
		devLiveSourceEnabled()
	) {
		return () => openDevLiveSource();
	}
	if (typeof EventSource === "undefined") {
		return null;
	}
	return (url) => new EventSource(url, { withCredentials: true });
}

/** By both clocks: the first one may stand still while the device sleeps. */
const pageAge = () =>
	Math.max(performance.now(), Date.now() - performance.timeOrigin);

export function browserLiveOptions(sink: LiveStreamSink): LiveClientOptions {
	return {
		channel:
			typeof BroadcastChannel === "undefined"
				? null
				: new BroadcastChannel(LIVE_CHANNEL_NAME),
		clock: {
			clearTimeout: (id) => clearTimeout(id),
			now: () => Date.now(),
			random: Math.random,
			setTimeout: (run, ms) => setTimeout(run, ms),
		},
		hidden: () => document.visibilityState === "hidden",
		locks:
			typeof navigator !== "undefined" && "locks" in navigator
				? navigator.locks
				: null,
		openStream: streamOpener(),
		pageAge,
		sink,
	};
}
