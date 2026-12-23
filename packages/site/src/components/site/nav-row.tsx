"use client";

// Shared pieces of the site navigation rows (apps/web's nav-list.tsx,
// nav-children.tsx and the rail's notifications row): the two layouts, focus
// ring, label fade order, the row's shape, the row icon with its unread badge
// and the dot of a page under a section. Titan Desktop's sidebar draws its
// rows from the same pieces (sidebar-nav.tsx, #1137), so the launcher's nav
// looks like the site's rail; the rail's sheet is apps/web/src/rail.css.
import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useCallback, useRef } from "react";

import { RingingBell, useRises } from "@/components/core/micro/ringing-bell";

/**
 * `rail`: the desktop column, an icon column whose labels fade in while it is
 * open (the `.rail` rules in src/rail.css). The labels are always in the
 * document, so each link keeps its name, and a row is as tall closed as open,
 * so nothing jumps under the pointer.
 * `drawer`: the phone drawer, always with labels and every group open.
 */
export type Mode = "rail" | "drawer";

export const FOCUS =
	"outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

export const label = (mode: Mode) =>
	mode === "rail" ? "rail-label" : "truncate";

/** Place of a row in the rail: the order in which its label fades in. */
export const order = (index: number) =>
	({ "--i": Math.min(index, 16) }) as CSSProperties;

/** The fixed 3rem box that holds a row's icon in the rail. */
export const ICON_BOX = "grid w-12 shrink-0 place-items-center self-stretch";

/**
 * A first-level row's shape: in the rail the `rail-row` pill (rail.css), in
 * the drawer a full-width round row. `small`: a row of the "More" groups.
 * The current section adds `font-bold` (and `bg-muted` in the drawer).
 */
export function rowClass(mode: Mode, small = false): string {
	if (mode === "rail") {
		return cn(
			"rail-row",
			FOCUS,
			small ? "h-9 text-[15px]" : "h-12 text-[19px] leading-6"
		);
	}
	return cn(
		"group flex items-center rounded-full transition-colors hover:bg-muted",
		FOCUS,
		small ? "gap-3.5 px-3 py-2 text-[15px]" : "gap-4 p-3 text-[19px] leading-6"
	);
}

/** A page under a section: bold while it (or a page under it) is open. */
export const pageTone = (open: boolean) =>
	open
		? "font-semibold text-foreground"
		: "text-muted-foreground hover:text-foreground";

/**
 * The rail's mark for a page under a section, in the icon's box: a dot,
 * larger and full ink while the page is open. `nested`: a page under a page.
 */
export function PageDot({ nested, open }: { nested: boolean; open: boolean }) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"rounded-full",
				nested && (open ? "size-1.5" : "size-1"),
				!nested && (open ? "size-2" : "size-1.5"),
				open ? "bg-foreground" : "bg-foreground/25"
			)}
		/>
	);
}

/**
 * Where the rail's popovers and menus open: to the right of the closed rail,
 * 8px off its edge, top aligned with their row, moved up only to stay on
 * screen. Spread on a `PopoverContent` or `DropdownMenuContent` with the
 * anchor of `useRailAnchor`.
 */
export const RAIL_MENU = {
	align: "start",
	collisionPadding: 8,
	side: "right",
	sideOffset: 8,
} as const;

/**
 * A rail row as a menu anchor: its height, at the closed rail's right edge
 * (the rail's left padding, `--rail-pad`, plus 4rem; see rail.css). The menu
 * keeps that place while the rail opens or closes, and the rail stays closed
 * while it is open (`[data-rail-menu]` in rail.css), so nothing lies under
 * it. A rail the player keeps open stays open, and the menu opens at its
 * open edge. Put `ref` and `data-rail-menu` on the trigger.
 */
export function useRailAnchor<T extends HTMLElement>() {
	const ref = useRef<T | null>(null);
	const anchor = useCallback(() => {
		const el = ref.current;
		if (!el) {
			return null;
		}
		return {
			contextElement: el,
			getBoundingClientRect: () => {
				const row = el.getBoundingClientRect();
				const rail = el.closest(".rail");
				if (!rail) {
					return row;
				}
				const rem =
					Number.parseFloat(
						getComputedStyle(document.documentElement).fontSize
					) || 16;
				const pad = Number.parseFloat(getComputedStyle(rail).paddingLeft) || 0;
				// A rail kept open (#858) stays open with its menu: the menu
				// opens past its 13rem of labels instead.
				const width = rail.hasAttribute("data-kept-open") ? 17 : 4;
				const edge = rail.getBoundingClientRect().left + pad + width * rem;
				return new DOMRect(edge, row.top, 0, row.height);
			},
		};
	}, []);
	return { anchor, ref };
}

/** What a counter says: "!" for something to claim, else the number (#1559). */
const countText = (count: number, claim: boolean): string => {
	if (claim) {
		return "!";
	}
	return count > 99 ? "99+" : String(count);
};

/** The same for screen readers, after the row's name; "" without a counter. */
export const countWords = (count: number, claim = false): string => {
	if (claim) {
		return "something to claim";
	}
	return count > 0 ? `${count} new ${count === 1 ? "item" : "items"}` : "";
};

export function RowIcon({
	icon: Icon,
	active,
	badge,
	bell = false,
	claim = false,
	mark,
	small,
}: {
	icon: LucideIcon;
	active: boolean;
	badge?: number;
	bell?: boolean;
	/** Something waits to be claimed: the badge is a "!". */
	claim?: boolean;
	/** A mark on the icon's corner (the "New" dot of the closed rail). */
	mark?: ReactNode;
	small?: boolean;
}) {
	const rises = useRises(badge ?? 0);
	const glyphClass = cn(
		small ? "size-[18px]" : "size-6",
		active ? "text-foreground" : "text-foreground/85"
	);
	return (
		<span className="relative shrink-0">
			{/* Notifications: the bell rings when one arrives. */}
			{bell ? (
				<RingingBell
					className={glyphClass}
					strokeWidth={active ? 2.4 : 1.8}
					unread={badge ?? 0}
				/>
			) : (
				<Icon
					aria-hidden="true"
					className={glyphClass}
					strokeWidth={active ? 2.4 : 1.8}
				/>
			)}
			{badge || claim ? (
				<span
					aria-hidden="true"
					className="badge-pop absolute -top-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 font-bold text-[10px] text-brand-foreground leading-none"
					data-pop={rises > 0 ? "" : undefined}
					// A new key pops the badge again for each new notification.
					key={rises}
				>
					{countText(badge ?? 0, claim)}
				</span>
			) : null}
			{mark}
		</span>
	);
}

/** The quiet rail has no icons, so a row's count follows its word. */
export function QuietCount({
	claim = false,
	count = 0,
	rail,
}: {
	claim?: boolean;
	count?: number;
	rail: boolean;
}) {
	if (!(rail && (claim || count))) {
		return null;
	}
	return (
		<span
			className="rail-label ml-2 text-brand-text tabular-nums"
			data-quiet-word=""
		>
			{countText(count, claim)}
		</span>
	);
}

/**
 * The counter of a row with no icon to sit on (a page under a section, the
 * phone's menu button): the icon's badge as a pill of its own, with its words
 * for screen readers.
 */
export function RowCount({
	claim = false,
	className,
	count,
}: {
	claim?: boolean;
	className?: string;
	count: number;
}) {
	if (!(claim || count > 0)) {
		return null;
	}
	return (
		<span
			className={cn(
				"inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-brand px-1 font-bold text-[10px] text-brand-foreground tabular-nums leading-none",
				className
			)}
		>
			<span aria-hidden="true">{countText(count, claim)}</span>
			<span className="sr-only">, {countWords(count, claim)}</span>
		</span>
	);
}
