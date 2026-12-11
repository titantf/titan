// Web presence from open live streams. A signed-in browser that holds a
// stream has the site open, which is what the web heartbeat
// (`POST /api/core/presence`, every 5 minutes) reported. So the stream marks
// the user present when it opens and again every LIVE_PRESENCE_BEAT_MS while
// it stays open, through the same write and the same per-user debounce as the
// heartbeat route. The web client keeps its own heartbeat only while it has
// no open stream (the fallback).
//
// Only streams that ask for it count (`?presence=1`, which the website
// sends): the desktop launcher and the mobile app never sent the web
// heartbeat, and "Online on the web" keeps meaning what it says. The website
// stops its heartbeat exactly when such a stream of its own is open, so the
// two never leave a gap between them.
import { log } from "evlog";

import { errorMessage } from "../../lib/errors";
import { acceptPresenceBeat, touchWebPresence } from "../core/presence";
import { openLiveStreams } from "./streams";

/** The interval of the web heartbeat this replaces. */
export const LIVE_PRESENCE_BEAT_MS = 5 * 60_000;

export interface PresenceDeps {
	accept: (userId: string) => boolean;
	touch: (userId: string) => Promise<void>;
}

const defaultDeps: PresenceDeps = {
	accept: acceptPresenceBeat,
	touch: touchWebPresence,
};

/** Mark one user present (debounced per user); never throws. */
export async function beatLivePresence(
	userId: string,
	deps: PresenceDeps = defaultDeps
): Promise<boolean> {
	if (!deps.accept(userId)) {
		return false;
	}
	try {
		await deps.touch(userId);
		return true;
	} catch (error) {
		log.warn({
			action: "live.presence_failed",
			error: errorMessage(error),
		});
		return false;
	}
}

/** Mark every user with an open stream that carries presence. Returns how many were written. */
export async function beatOpenStreams(
	deps: PresenceDeps = defaultDeps
): Promise<number> {
	const users = new Set<string>();
	for (const stream of openLiveStreams()) {
		if (stream.presence && stream.viewer.userId !== null) {
			users.add(stream.viewer.userId);
		}
	}
	const written = await Promise.all(
		[...users].map((userId) => beatLivePresence(userId, deps))
	);
	return written.filter(Boolean).length;
}

/** Beat for the open streams every LIVE_PRESENCE_BEAT_MS; returns `stop`. */
export function startLivePresence(
	everyMs = LIVE_PRESENCE_BEAT_MS,
	deps: PresenceDeps = defaultDeps
): () => void {
	const timer = setInterval(() => {
		beatOpenStreams(deps).catch(() => undefined);
	}, everyMs);
	timer.unref?.();
	return () => clearInterval(timer);
}
