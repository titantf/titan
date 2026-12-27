// The start of this process's shutdown, for requests that hold their answer
// open on purpose: the long-polls of the game API (chat, rcon, revs). When
// the drain begins they answer at once with what they have, so a deploy does
// not wait out their hold and the plugin's next call reaches the instance
// that takes over. `createShutdown` (./shutdown.ts) begins the drain as its
// first step.

interface DrainState {
	draining: boolean;
	listeners: Set<() => void>;
}

// `bun --hot` re-evaluates modules: the drain is process-wide state.
const registry = globalThis as { __hypeDrain?: DrainState };
const drain = (): DrainState => {
	registry.__hypeDrain ??= { draining: false, listeners: new Set() };
	return registry.__hypeDrain;
};

/** True from the start of the shutdown on. */
export const isDraining = (): boolean => drain().draining;

/**
 * Call `listener` once when the drain begins. A request that is about to
 * wait checks `isDraining` first, since a drain that already began calls
 * nobody. Returns the unsubscribe (call it when the wait ends).
 */
export function onDrain(listener: () => void): () => void {
	const { listeners } = drain();
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** Begin the drain: every waiting request is told now. Returns how many. */
export function beginDrain(): number {
	const state = drain();
	state.draining = true;
	const waiting = [...state.listeners];
	state.listeners.clear();
	for (const listener of waiting) {
		try {
			listener();
		} catch {
			// a held request handles its own errors
		}
	}
	return waiting.length;
}

const EVENT_STREAM = "text/event-stream";

/**
 * An answer on its way out. Once the drain began it asks to close its
 * connection, so the site does not send its next request on one that this
 * process is about to close (#2355). An event stream always asks for it: it
 * ends with the process.
 */
export function lastAnswer(response: Response): Response {
	if (
		isDraining() ||
		response.headers.get("content-type")?.startsWith(EVENT_STREAM)
	) {
		response.headers.set("connection", "close");
	}
	return response;
}

/** Requests waiting for the drain (tests: nothing may be left behind). */
export const drainListenerCount = (): number => drain().listeners.size;

/** Hold requests again (tests; a process that drained does not come back). */
export function resetDrain(): void {
	drain().draining = false;
}
