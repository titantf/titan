/** The shortest and the longest wait before a client opens a stream again. */
const MIN_MS = 1000;
const MAX_MS = 6000;

/**
 * The `retry:` of one Server-Sent Events stream: how long the client waits
 * before it opens the stream again. A release ends every stream at the same
 * moment, so each stream gets its own wait and the clients come back spread
 * out. `random` is in [0, 1).
 */
export const sseRetryMs = (random: number = Math.random()): number =>
	Math.round(MIN_MS + (MAX_MS - MIN_MS) * random);
