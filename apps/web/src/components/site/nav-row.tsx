"use client";

// Shared pieces of the site navigation rows (nav-list.tsx and the rail's
// notifications row): the two layouts, focus ring, label fade order and the
// row icon with its unread badge.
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
 * it. Put `ref` and `data-rail-menu` on the trigger.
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
				const edge = rail.getBoundingClientRect().left + pad + 4 * rem;
				return new DOMRect(edge, row.top, 0, row.height);
			},
		};
	}, []);
	return { anchor, ref };
}

export function RowIcon({
	icon: Icon,
	active,
	badge,
	bell = false,
	mark,
	small,
}: {
	icon: LucideIcon;
	active: boolean;
	badge?: number;
	bell?: boolean;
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
			{badge ? (
				<span
					aria-hidden="true"
					className="badge-pop absolute -top-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 font-bold text-[10px] text-brand-foreground leading-none"
					data-pop={rises > 0 ? "" : undefined}
					// A new key pops the badge again for each new notification.
					key={rises}
				>
					{badge > 99 ? "99+" : String(badge)}
				</span>
			) : null}
			{mark}
		</span>
	);
}

/** The quiet rail has no icons, so a row's count follows its word. */
export function QuietCount({ count, rail }: { count?: number; rail: boolean }) {
	if (!(rail && count)) {
		return null;
	}
	return (
		<span
			className="rail-label ml-2 text-brand-text tabular-nums"
			data-quiet-word=""
		>
			{count > 99 ? "99+" : String(count)}
		</span>
	);
}
