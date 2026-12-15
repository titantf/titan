// The launcher's own right-click menu, as data: what a menu holds for the
// thing under the pointer, where it sits in the window and how the arrow keys
// move through it. No DOM here (components/context-menu.tsx draws it), so
// every rule is unit tested.

import type { LucideIcon } from "lucide-react";
import {
	ArrowLeftIcon,
	ArrowRightIcon,
	ClipboardIcon,
	CodeIcon,
	CopyIcon,
	GlobeIcon,
	ImageIcon,
	LinkIcon,
	RotateCwIcon,
	ScissorsIcon,
	TextSelectIcon,
} from "lucide-react";

import type { MenuKeys } from "./menu-keys";

export interface MenuAction {
	/** A destructive action (Delete, Uninstall): drawn in the danger colour. */
	danger?: boolean;
	/** Shown dimmed and skipped by the arrow keys. */
	disabled?: boolean;
	icon: LucideIcon;
	id: string;
	/** The row's shortcut, shown at its end. Only keys that really work get one. */
	keys?: MenuKeys;
	kind?: "action";
	label: string;
	run: () => void;
}

export interface MenuSeparator {
	id: string;
	kind: "separator";
}

export type MenuEntry = MenuAction | MenuSeparator;

/** `name` sets one gap apart from another; a row may have the same name. */
export const separator = (name: string): MenuSeparator => ({
	id: `gap-${name}`,
	kind: "separator",
});

export const isAction = (entry: MenuEntry): entry is MenuAction =>
	entry.kind !== "separator";

/** Drops separators at the ends and runs of them, so groups that came out empty leave no gap. */
export function tidyEntries(entries: readonly MenuEntry[]): MenuEntry[] {
	const out: MenuEntry[] = [];
	for (const entry of entries) {
		if (isAction(entry)) {
			out.push(entry);
		} else if (out.length > 0 && isAction(out.at(-1) as MenuEntry)) {
			out.push(entry);
		}
	}
	while (out.length > 0 && !isAction(out.at(-1) as MenuEntry)) {
		out.pop();
	}
	return out;
}

/**
 * The next row the arrow keys land on: `delta` +1 (down) or -1 (up) from
 * `current`, wrapping, skipping separators and disabled rows. -1 when nothing
 * can be picked. `current` -1 means nothing highlighted yet.
 */
export function stepIndex(
	entries: readonly MenuEntry[],
	current: number,
	delta: 1 | -1
): number {
	const n = entries.length;
	if (n === 0) {
		return -1;
	}
	let i = current;
	if (i < 0) {
		i = delta === 1 ? -1 : n;
	}
	for (let step = 0; step < n; step += 1) {
		i = (((i + delta) % n) + n) % n;
		const entry = entries[i];
		if (entry && isAction(entry) && !entry.disabled) {
			return i;
		}
	}
	return -1;
}

/** The first (or last) row that can be picked; -1 when none can. */
export const edgeIndex = (entries: readonly MenuEntry[], last: boolean) =>
	stepIndex(entries, -1, last ? -1 : 1);

export interface Size {
	height: number;
	width: number;
}

/**
 * Where the menu's top-left corner goes for a click at `point`: right of and
 * below the pointer when it fits, else flipped to the left / above, and
 * always kept `margin` px inside the window (a menu taller than the window
 * starts at the top margin and scrolls).
 */
export function placeMenu(
	point: { x: number; y: number },
	menu: Size,
	view: Size,
	margin = 8
): { left: number; top: number } {
	const place = (at: number, size: number, room: number) => {
		if (at + size <= room - margin) {
			return at;
		}
		if (at - size >= margin) {
			return at - size;
		}
		return Math.max(margin, room - margin - size);
	};
	return {
		left: place(point.x, menu.width, view.width),
		top: place(point.y, menu.height, view.height),
	};
}

/** What is under the pointer, read from the DOM (lib/menu-target.ts). */
export interface MenuTarget {
	/** An input or text area (or contenteditable) under the pointer. */
	editable: {
		/** Some of its text is selected. */
		hasSelection: boolean;
		/** It holds any text at all. */
		hasText: boolean;
		readOnly: boolean;
	} | null;
	/** An `<img>` under the pointer (its loaded address). */
	image: string | null;
	/** An http(s) link under the pointer. */
	link: string | null;
	/** Text selected on the page (outside inputs), trimmed of nothing. */
	selection: string;
}

export interface TextActions {
	copy: () => void;
	copyImage: () => void;
	copyLink: () => void;
	cut: () => void;
	openLink: () => void;
	paste: () => void;
	selectAll: () => void;
}

const ctrl = (key: string): MenuKeys => ({ ctrl: true, key });

/**
 * The text, link and image rows for a target: what every right-click menu
 * offers on top of its own rows (a server row with text selected still gets
 * Copy).
 */
export function textEntries(
	target: MenuTarget,
	actions: TextActions
): MenuEntry[] {
	const entries: MenuEntry[] = [];
	if (target.link) {
		entries.push(
			{
				icon: GlobeIcon,
				id: "open-link",
				label: "Open in browser",
				run: actions.openLink,
			},
			{
				icon: LinkIcon,
				id: "copy-link",
				label: "Copy link",
				run: actions.copyLink,
			},
			separator("link")
		);
	}
	if (target.image) {
		entries.push(
			{
				icon: ImageIcon,
				id: "copy-image",
				label: "Copy image",
				run: actions.copyImage,
			},
			separator("image")
		);
	}
	const field = target.editable;
	const writable = field !== null && !field.readOnly;
	const selected = field ? field.hasSelection : Boolean(target.selection);
	if (writable && selected) {
		entries.push({
			icon: ScissorsIcon,
			id: "cut",
			keys: ctrl("X"),
			label: "Cut",
			run: actions.cut,
		});
	}
	if (selected) {
		entries.push({
			icon: CopyIcon,
			id: "copy",
			keys: ctrl("C"),
			label: "Copy",
			run: actions.copy,
		});
	}
	if (writable) {
		entries.push({
			icon: ClipboardIcon,
			id: "paste",
			keys: ctrl("V"),
			label: "Paste",
			run: actions.paste,
		});
	}
	if (field ? field.hasText : selected) {
		entries.push(separator("select"), {
			icon: TextSelectIcon,
			id: "select-all",
			keys: ctrl("A"),
			label: "Select all",
			run: actions.selectAll,
		});
	}
	return tidyEntries(entries);
}

export interface PageActions {
	back: () => void;
	canGoBack: boolean;
	canGoForward: boolean;
	forward: () => void;
	/** Opens the web inspector; only dev builds inside the app pass it. */
	inspect?: () => void;
	reload: () => void;
}

/** Back, Forward and Reload: on every page, by menu or by key. */
export function pageEntries(page: PageActions, mac = false): MenuAction[] {
	return [
		{
			disabled: !page.canGoBack,
			icon: ArrowLeftIcon,
			id: "back",
			keys: mac ? ctrl("[") : { alt: true, key: "ArrowLeft" },
			label: "Back",
			run: page.back,
		},
		{
			disabled: !page.canGoForward,
			icon: ArrowRightIcon,
			id: "forward",
			keys: mac ? ctrl("]") : { alt: true, key: "ArrowRight" },
			label: "Forward",
			run: page.forward,
		},
		{
			icon: RotateCwIcon,
			id: "reload",
			keys: ctrl("R"),
			label: "Reload",
			run: page.reload,
		},
	];
}

/** The menu anywhere without a menu of its own: text rows, then Back / Forward / Reload. */
export function globalEntries(
	target: MenuTarget,
	text: TextActions,
	page: PageActions,
	mac = false
): MenuEntry[] {
	const entries: MenuEntry[] = [
		...textEntries(target, text),
		separator("text"),
		...pageEntries(page, mac),
	];
	if (page.inspect) {
		entries.push(separator("dev"), {
			icon: CodeIcon,
			id: "inspect",
			label: "Inspect",
			run: page.inspect,
		});
	}
	return tidyEntries(entries);
}

/** An element's own rows first, then the text rows for what is under the pointer. */
export function elementEntries(
	own: readonly MenuEntry[],
	target: MenuTarget,
	text: TextActions
): MenuEntry[] {
	return tidyEntries([...own, separator("own"), ...textEntries(target, text)]);
}
