// The body of one `GET /api/live` response: the connection of a reserved
// slot (./streams.ts) on Hono's stream, held until the stream ends. The route
// (routes/live.ts) decides who the stream is; this part is the same for
// every stream and is tested over a real socket (serve.test.ts).
import type { SSEStreamingApi } from "hono/streaming";
import type { LiveCloseReason, LiveConnectionOptions } from "./connection";
import { openLiveConnection } from "./connection";
import { beatLivePresence } from "./presence";
import type { OpenLiveStream } from "./streams";
import { releaseLiveStream } from "./streams";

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
		const reason = await connection.closed;
		if (reason === "stalled") {
			// The write the client never took would hold the end of the
			// response as well. Dropping it leaves nothing of this stream
			// waiting on the socket, which Bun closes at its idle timeout.
			stream.abort();
		}
		return reason;
	} finally {
		releaseLiveStream(slot);
	}
}
