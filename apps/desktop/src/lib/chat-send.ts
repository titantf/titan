// Sending a chat line outside any component's lifetime: the answer (or the
// failure) still lands when the player has switched channel or page since.
import type { PostMessageResponse } from "@hype/contracts/chat";
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { sendAnswered, sendFailed, sendStarted } from "./chat-answers";
import type { FailedMessage } from "./chat-store";
import { failedMessages } from "./chat-store";
import { keys } from "./keys";
import { call, errorMessage } from "./tauri";
import { launcherWrites } from "./write-guard";

/** The Rust bridge for chat writes; tests swap in a fake. */
export const chatBridge = { call };

/**
 * `chat_send` with the line's own Idempotency-Key. A send of the same line
 * while one is still out (Retry pressed twice, or while the first try runs)
 * joins it: one request, one answer for both (#804).
 */
function postLine(channel: string, message: FailedMessage) {
	return launcherWrites(`chat_send ${message.key}`, () =>
		chatBridge.call("chat_send", {
			channel,
			key: message.key,
			message: message.message,
		})
	);
}

/**
 * Posts `message` to `channel` with its Idempotency-Key. On failure the line
 * is kept in the channel's failed messages (faded, with Retry) and the
 * promise rejects. When only the answer was lost and the line is in the channel
 * already, it was sent.
 */
export async function sendChat(
	channel: string,
	message: FailedMessage,
	queryClient: QueryClient
): Promise<PostMessageResponse> {
	sendStarted(channel, message);
	try {
		const sent = await postLine(channel, message);
		sendAnswered(channel, message.key, sent.item.id);
		return sent;
	} catch (error) {
		failedMessages.add(channel, message);
		const item = sendFailed(message.key, error);
		if (item) {
			return { emotes: {}, item };
		}
		toast.error(errorMessage(error));
		throw error;
	} finally {
		queryClient
			.invalidateQueries({ queryKey: keys.chatChannels })
			.catch(() => undefined);
	}
}

/** Sends a failed line again with its own key; on success it leaves the list. */
export async function retryChat(
	channel: string,
	message: FailedMessage,
	queryClient: QueryClient
): Promise<PostMessageResponse> {
	sendStarted(channel, message);
	const sent = await postLine(channel, message).catch((error: unknown) => {
		const item = sendFailed(message.key, error);
		if (item) {
			return { emotes: {}, item };
		}
		toast.error(errorMessage(error));
		throw error;
	});
	sendAnswered(channel, message.key, sent.item.id);
	failedMessages.remove(channel, message.key);
	queryClient
		.invalidateQueries({ queryKey: keys.chatChannels })
		.catch(() => undefined);
	return sent;
}

/**
 * Deletes one of the player's messages. A second press while the first is
 * still out joins it, so it can't come back as a "couldn't delete" error
 * for a message that was deleted (#804).
 */
export function deleteChat(id: string) {
	return launcherWrites(`chat_delete ${id}`, () =>
		chatBridge.call("chat_delete", { id })
	);
}
