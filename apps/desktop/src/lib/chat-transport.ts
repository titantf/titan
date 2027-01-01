// The Tauri side of a chat channel's live stream (chat-stream.ts): each
// connection is one `chat_stream` call (src-tauri/src/chat.rs). Outside
// Tauri (browser mock) there is no stream: the status is `fallback` from the
// start, the feed polls, and only blocks (mock-blocks.ts) and the lines a test
// sends (mock-chat-lines.ts) arrive.
import type { LiveTransportEnd } from "@hype/contracts/live-connection";
import { Channel, invoke } from "@tauri-apps/api/core";

import type { ChatStreamHandlers, ChatTransport } from "./chat-stream";
import { openChatStream } from "./chat-stream";
import { onMockBlocks } from "./mock-blocks";
import { onMockLine, onMockResync } from "./mock-chat-lines";
import { isTauri } from "./tauri";

/** Frames of the `chat_stream` command's channel (`LiveFrame` in live.rs). */
type Frame = { kind: "open" } | { kind: "text"; text: string };

let lastStreamId = 0;

/** Each connection is one `chat_stream` call; closing it calls `chat_stream_close`. */
export const tauriChatTransport: ChatTransport = {
	open(target, handlers) {
		lastStreamId += 1;
		const id = lastStreamId;
		let closed = false;
		const onFrame = new Channel<Frame>();
		onFrame.onmessage = (frame) => {
			if (closed) {
				return;
			}
			if (frame.kind === "open") {
				handlers.onOpen();
			} else {
				handlers.onText(frame.text);
			}
		};
		invoke<LiveTransportEnd>("chat_stream", {
			id,
			onFrame,
			target,
		})
			.catch((): LiveTransportEnd => ({ retryAfter: null, status: 0 }))
			.then((end) => {
				if (!closed) {
					handlers.onEnd(end);
				}
			});
		return () => {
			closed = true;
			invoke("chat_stream_close", { id }).catch(() => undefined);
		};
	},
};

/**
 * The stream of `channel` in the app, or `fallback` (polling) outside Tauri.
 * `list`: the channel list's own stream, which runs beside the open channel's.
 */
export function listenToChannel(
	channel: string,
	live: string | null,
	handlers: ChatStreamHandlers,
	{ list }: { list?: boolean } = {}
): () => void {
	if (!isTauri()) {
		handlers.onStatus("fallback");
		const stops = [
			onMockBlocks((blocks) => handlers.onBlocks?.(blocks)),
			onMockLine((line) => {
				if (channel === "global") {
					handlers.onMessage(line);
				}
			}),
			onMockResync((isLive) => {
				if (isLive) {
					handlers.onStatus("live");
				}
				handlers.onResync();
			}),
		];
		return () => {
			for (const stop of stops) {
				stop();
			}
		};
	}
	return openChatStream({
		channel,
		handlers,
		list,
		live,
		transport: tauriChatTransport,
	});
}
