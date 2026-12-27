"use client";

import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";
import { useMemo } from "react";
import type { LiveLasts } from "@/components/chat/channel-last";
import { useLasts } from "@/components/chat/use-lasts";

import { type ChatStreamHandlers, useChatStream } from "./use-chat-stream";

const ignore = () => undefined;

/**
 * The newest message of every channel while the list shows (`enabled`), from
 * the list's own stream (use-lasts.ts), from where the list was read (`live`)
 * on.
 */
export function useLiveLast(
	enabled: boolean,
	live: string | null
): {
	emotes: Record<string, string>;
	lasts: LiveLasts;
} {
	const { emotes, handlers: kept, lasts } = useLasts();
	const handlers = useMemo<ChatStreamHandlers>(
		() => ({
			...kept,
			onMap: ignore,
			onMembers: ignore,
			onPresence: ignore,
			onTyping: ignore,
		}),
		[kept]
	);
	useChatStream({
		channelId: GLOBAL_CHANNEL,
		enabled,
		handlers,
		list: true,
		live,
	});
	return { emotes, lasts };
}
