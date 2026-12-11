"use client";

import { Button } from "@hype/ui/components/button";
import { SmileIcon } from "lucide-react";
import { lazy } from "react";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { useEmotes } from "./use-emotes";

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
