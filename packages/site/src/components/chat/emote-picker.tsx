"use client";

import type { EmotesResponse } from "@hype/contracts/chat";
import { isEmojiReaction } from "@hype/contracts/emoji";
import type { EmoteLite } from "@hype/contracts/forum";
import { useQuery } from "@tanstack/react-query";
import { lazy, type ReactNode } from "react";
import {
	preloadChunk,
	type TriggerElement,
} from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { api } from "@/lib/api-client";

export const EMOTES_QUERY_KEY = ["chat", "emotes"] as const;

export function useEmotes(enabled = true) {
	return useQuery({
		enabled,
		queryFn: () => api.get<EmotesResponse>("/api/chat/emotes"),
		queryKey: EMOTES_QUERY_KEY,
		staleTime: 60_000,
	});
}

export interface EmotePickerProps {
	align?: "end" | "start";
	children?: ReactNode;
	/** Ids that are not offered: the reactions someone gave already. */
	exclude?: ReadonlySet<string>;
	onOpenChange?: (open: boolean) => void;
	/** A site emote, or a standard emoji: its `id` is then the emoji itself. */
	onPick: (emote: EmoteLite) => void;
	trigger: TriggerElement;
}

/** What a pick puts in a text: the emoji itself, or the emote's `:name:`. */
export const emoteAsText = ({ id, name }: EmoteLite): string =>
	isEmojiReaction(id) ? id : `:${name}:`;

export const loadEmotePopover = () => import("./emote-popover");
const EmotePopover = lazy(() =>
	loadEmotePopover().then((m) => ({ default: m.EmotePopover }))
);
export const preloadEmotePopover = preloadChunk(loadEmotePopover);

/**
 * The one picker for the site's emotes and the standard emoji (#6344): in
 * every text box, and behind the plus of the reactions. The popover, on a
 * phone a drawer, is a chunk of its own that loads on the trigger's first
 * press (see core/lazy-menu.tsx), and so do the emotes and the emoji.
 */
export function EmotePicker(props: EmotePickerProps) {
	return (
		<LazyMenu
			haspopup="dialog"
			popup={<EmotePopover {...props} />}
			preload={preloadEmotePopover}
			trigger={props.trigger}
		>
			{props.children}
		</LazyMenu>
	);
}
