// The one in-process publish function of live server changes. Every change
// to a live document that readers can see bumps its `revision` and comes
// through here (./store.ts), so the browser push (Server-Sent Events on the
// change-stream hub) can subscribe without touching the status code.
import { log } from "evlog";

import type { ServerLiveChange } from "./types";

type Listener = (change: ServerLiveChange) => void;

const listeners = new Set<Listener>();

/** Subscribe to live server changes. Returns the unsubscribe function. */
export function onServerLiveChange(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/**
 * Hand a committed change to every subscriber. A throwing subscriber is
 * logged and skipped: it never fails the write that published.
 */
export function publishServerLiveChange(change: ServerLiveChange): void {
	for (const listener of listeners) {
		try {
			listener(change);
		} catch (error) {
			log.warn({
				action: "servers.live.publish",
				error: error instanceof Error ? error.message : String(error),
				serverId: change.serverId,
			});
		}
	}
}
