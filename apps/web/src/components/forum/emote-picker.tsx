"use client";

import type { ReactNode } from "react";
import { lazy } from "react";
import type { TriggerElement } from "@/components/core/lazy-dialog";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import type { EmoteLite } from "./types";

export interface EmotePickerProps {
	children?: ReactNode;
	/** Emote ids to hide (legacy: emotes already used as a reaction). */
	exclude?: Set<string>;
	onPick: (emote: EmoteLite) => void;
	trigger: TriggerElement;
}

const loadPopover = () => import("./emote-popover");
const EmotePopover = lazy(() =>
	loadPopover().then((m) => ({ default: m.EmotePopover }))
);
const preloadPopover = preloadChunk(loadPopover);

/**
 * Emote picker: My Emotes / My Favourites / All Emotes (legacy hotbar +
 * reaction picker). The popover is a chunk of its own that loads on the
 * trigger's first press (see core/lazy-menu.tsx).
 */
export function EmotePicker(props: EmotePickerProps) {
	return (
		<LazyMenu
			haspopup="dialog"
			popup={<EmotePopover {...props} />}
			preload={preloadPopover}
			trigger={props.trigger}
		>
			{props.children}
		</LazyMenu>
	);
}
