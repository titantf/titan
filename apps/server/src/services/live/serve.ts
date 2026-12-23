// The body of one `GET /api/live` response: the connection of a reserved
// slot (./streams.ts) on Hono's stream, held until the stream ends. The route
// (routes/live.ts) decides who the stream is; this part is the same for
// every stream and is tested over a real socket (serve.test.ts).
import type { SSEStreamingApi } from "hono/streaming";

import {
	type LiveCloseReason,
	type LiveConnectionOptions,
	openLiveConnection,
} from "./connection";
import { beginLauncherPresence } from "./launcher-presence";
import { beatLivePresence } from "./presence";
import { type OpenLiveStream, releaseLiveStream } from "./streams";

/** What the response body needs of Hono's stream. */
export type LiveBody = Pick<SSEStreamingApi, "abort" | "onAbort" | "write">;

/**
 * Serve `slot` on `stream` and resolve with the reason once it has ended.
 * The slot is released whatever happens. There is no await between the
 * caller taking the slot and the connection existing, so a slot that is
 * listed can always be ended.
 */
export async function serveLiveStream(
	stream: LiveBody,
	slot: OpenLiveStream,
	options: Omit<LiveConnectionOptions, "sink" | "viewer">,
	beat: (userId: string) => Promise<unknown> = beatLivePresence
): Promise<LiveCloseReason> {
	let endLauncher: ReturnType<typeof beginLauncherPresence> | null = null;
	let ended: LiveCloseReason | null = null;
	try {
		const connection = openLiveConnection({
			...options,
			sink: { write: (text) => stream.write(text) },
			viewer: slot.viewer,
		});
		slot.close = connection.close;
		stream.onAbort(() => connection.close("client"));
		if (slot.presence && slot.viewer.userId !== null) {
			beat(slot.viewer.userId).catch(() => undefined);
		}
		if (slot.launcher) {
			endLauncher = beginLauncherPresence(slot);
		}
		const reason = await connection.closed;
		ended = reason;
		if (reason === "stalled") {
			// The write the client never took would hold the end of the
			// response as well. Dropping it leaves nothing of this stream
			// waiting on the socket, which Bun closes at its idle timeout.
			stream.abort();
		}
		return reason;
	} finally {
		releaseLiveStream(slot);
		// Not awaited: the end of the response never waits for the database.
		endLauncher?.(ended).catch(() => undefined);
	}
}
