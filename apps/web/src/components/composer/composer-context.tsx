"use client";

import {
	createContext,
	type Dispatch,
	type ReactNode,
	useContext,
} from "react";
import { createPortal } from "react-dom";

import type { ComposerAction, ComposerState } from "./composer-state";

/*
 * What the comment lists use of the floating composer. Kept apart from the
 * bar itself (composer-root.tsx), so the feed, which draws the same comment
 * lists without a bar, carries none of the bar's code.
 */

export interface ComposerContextValue {
	dispatch: Dispatch<ComposerAction>;
	/** The bar's Reply panel, where the page's reply box is drawn. */
	replySlot: HTMLElement | null;
	setReplySlot: (el: HTMLElement | null) => void;
	state: ComposerState;
}

export const ComposerContext = createContext<ComposerContextValue | null>(null);

/** The page's floating composer, or null where a page has none. */
export function useComposer(): ComposerContextValue | null {
	return useContext(ComposerContext);
}

/**
 * Draws its children (the reply box, or the sign-in when signed out) in the
 * floating composer's Reply panel. Nothing on a page without a composer.
 */
export function ComposerReply({ children }: { children: ReactNode }) {
	const composer = useComposer();
	if (!composer?.replySlot) {
		return null;
	}
	return createPortal(children, composer.replySlot);
}

/** Where the bar sits: sticky at the end of the page column. */
export const BAR_POSITION = [
	"sticky z-10 mt-6",
	// Phone: clear of the bottom bar and its raised Play button.
	"bottom-[calc(6.5rem+env(safe-area-inset-bottom))] md:bottom-4",
].join(" ");

/** The bar's surface: the bottom bar's popover pill and shadow. */
export const BAR_SURFACE =
	"rounded-3xl bg-popover p-1.5 text-popover-foreground shadow-[0_10px_30px_-8px_rgb(0_0_0/0.28)] dark:shadow-[0_12px_32px_-6px_rgb(0_0_0/0.7)]";
