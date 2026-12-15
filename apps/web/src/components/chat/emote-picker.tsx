"use client";

import type { EmotesResponse } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { SmileIcon } from "lucide-react";
import { lazy } from "react";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { api } from "@/lib/api-client";

export const EMOTES_QUERY_KEY = ["chat", "emotes"] as const;

export function useEmotes() {
	return useQuery({
		queryFn: () => api.get<EmotesResponse>("/api/chat/emotes"),
		queryKey: EMOTES_QUERY_KEY,
		staleTime: 60_000,
	});
}

const loadPopover = () => import("./emote-popover");
const EmotePopover = lazy(() =>
	loadPopover().then((m) => ({ default: m.EmotePopover }))
);
const preloadPopover = preloadChunk(loadPopover);

/**
 * Emote menu (legacy load_chat dropdown: My Emotes / My Favourites / All
 * Emotes). `className` styles the trigger (the composer makes it round). The
 * popover is a chunk of its own that loads on the first press (see
 * core/lazy-menu.tsx); the emote list is fetched with the page, as before, so
 * it is ready when the popover opens.
 */
export function EmotePicker({
	onPick,
	className,
	align = "end",
}: {
	onPick: (token: string) => void;
	className?: string;
	align?: "start" | "end";
}) {
	useEmotes();
	const trigger = (
		<Button
			aria-label="Emotes"
			className={className}
			size="icon-sm"
			type="button"
			variant="ghost"
		/>
	);
	return (
		<LazyMenu
			haspopup="dialog"
			popup={<EmotePopover align={align} onPick={onPick} trigger={trigger} />}
			preload={preloadPopover}
			trigger={trigger}
		>
			<SmileIcon />
		</LazyMenu>
	);
}
