"use client";

import type {
	HTMLAttributes,
	MouseEvent,
	ReactElement,
	ReactNode,
	RefObject,
} from "react";
import { cloneElement, useRef, useState } from "react";

/** An element that opens a dialog (a button, usually). */
export type TriggerElement = ReactElement<HTMLAttributes<HTMLElement>>;

/*
 * Dialogs whose code is a chunk of its own (next/dynamic). The page draws only
 * the trigger; the dialog mounts the first time it opens and stays mounted
 * after, so its close animation still plays and its fields keep their text.
 */

/** False until `open` is first true, then true for good. */
export function useOpenedOnce(open: boolean): boolean {
	const [opened, setOpened] = useState(open);
	if (open && !opened) {
		setOpened(true);
	}
	return opened;
}

/**
 * Open state of a dialog that is either controlled (`open` + `onOpenChange`)
 * or keeps its own. `mounted` turns true at the first open and stays true.
 */
export function useLazyDialogState(
	open?: boolean,
	onOpenChange?: (open: boolean) => void
) {
	const [ownOpen, setOwnOpen] = useState(false);
	const isOpen = open ?? ownOpen;
	const mounted = useOpenedOnce(isOpen);
	const setOpen = (next: boolean) => {
		setOwnOpen(next);
		onOpenChange?.(next);
	};
	return { isOpen, mounted, setOpen };
}

/**
 * The dialog's trigger, drawn before the dialog's code is in. It carries the
 * attributes Base UI's Dialog.Trigger would (aria-haspopup, aria-expanded),
 * opens the dialog on a press (pointer, Enter or Space) and starts the
 * download when it is pointed at or focused. Give the dialog `finalFocus` =
 * the returned ref so focus comes back here on close.
 */
export function useLazyDialogTrigger({
	children,
	isOpen,
	onOpen,
	preload,
	trigger,
}: {
	/** Replaces the trigger element's own children when given. */
	children?: ReactNode;
	isOpen: boolean;
	onOpen: () => void;
	preload: () => void;
	trigger?: TriggerElement;
}): { node: ReactNode; ref: RefObject<HTMLElement | null> } {
	const ref = useRef<HTMLElement | null>(null);
	if (!trigger) {
		return { node: null, ref };
	}
	const props = {
		"aria-expanded": isOpen,
		"aria-haspopup": "dialog" as const,
		onClick: (event: MouseEvent<HTMLElement>) => {
			trigger.props.onClick?.(event);
			onOpen();
		},
		onFocus: preload,
		onPointerEnter: preload,
		ref,
	};
	const node =
		children === undefined
			? cloneElement(trigger, props)
			: cloneElement(trigger, props, children);
	return { node, ref };
}

/** Starts a chunk's download early and ignores a failure (the open retries). */
export const preloadChunk = (load: () => Promise<unknown>) => () => {
	load().catch(() => undefined);
};
