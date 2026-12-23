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
	/** The bar's reply panel, where the page's reply box is drawn. */
	replySlot: HTMLElement | null;
	/** The name on the folded pill; the reply box in the bar uses the same prompt. */
	replyTo: string | null;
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
 * floating reply bar. Nothing on a page without one.
 */
export function ComposerReply({ children }: { children: ReactNode }) {
	const composer = useComposer();
	if (!composer?.replySlot) {
		return null;
	}
	return createPortal(children, composer.replySlot);
}

/**
 * Where the bar sits: sticky at the end of its column, 16px under it. A box
 * that scrolls itself with a padding under the bar (the post dialog) sets
 * --composer-bottom to 0: the padding counts on top of it, and more would
 * lift the bar over the last comment (#1221).
 */
export const BAR_POSITION = [
	"sticky z-10 mt-4",
	// Phone: clear of the bottom bar and its raised Play button (the
	// launcher, without that bar, sets --composer-bottom).
	"bottom-[var(--composer-bottom,calc(6.5rem+env(safe-area-inset-bottom)))] md:bottom-[var(--composer-bottom,1rem)]",
].join(" ");

/**
 * The bar's surface: a plain fill one step above the comment cards, so it
 * stands out without a line, ring or shadow (#1472).
 */
export const BAR_SURFACE =
	"rounded-3xl bg-secondary p-1.5 text-secondary-foreground";
