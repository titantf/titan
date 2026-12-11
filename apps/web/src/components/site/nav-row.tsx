"use client";

// Shared pieces of the site navigation rows (nav-list.tsx and the rail's
// notifications row): the two layouts, focus ring, label fade order and the
// row icon with its unread badge.
import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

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
					className="badge-pop bg-brand text-brand-foreground absolute -top-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-bold"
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
			className="rail-label text-brand-text ml-2 tabular-nums"
			data-quiet-word=""
		>
			{count > 99 ? "99+" : String(count)}
		</span>
	);
}
