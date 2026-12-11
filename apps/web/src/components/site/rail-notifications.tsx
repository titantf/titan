"use client";

import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useRef, useState } from "react";

import { isActivePath } from "@/config/nav";

import { bellLabel } from "./bell-label";
import { FOCUS, ICON_BOX, order, QuietCount, RowIcon } from "./nav-row";

// The list loads on first open, so the shell does not carry it.
const NotificationsPanel = dynamic(
	() => import("./notifications-panel").then((m) => m.NotificationsPanel),
	{ loading: () => <Skeleton className="m-3 h-40" /> }
);

/**
 * The rail's Notifications row: a button that opens the latest notifications
 * beside the rail, with a link to the full page. The popover lines up with
 * the edge of the open rail's labels (3rem icon + 13rem labels from the row's
 * start, see rail.css), not with the row's own width, so it never covers the
 * other labels. An open popover holds the rail open (`[data-popup-open]`).
 */
export function RailNotifications({
	icon,
	index,
	pathname,
	title,
	unread,
}: {
	icon: LucideIcon;
	index: number;
	pathname: string;
	title: string;
	unread: number;
}) {
	const active = isActivePath(pathname, "/notifications");
	const [open, setOpen] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const anchor = useCallback(() => {
		const el = trigger.current;
		if (!el) {
			return null;
		}
		return {
			contextElement: el,
			getBoundingClientRect: () => {
				const row = el.getBoundingClientRect();
				const rem =
					Number.parseFloat(
						getComputedStyle(document.documentElement).fontSize
					) || 16;
				return new DOMRect(row.left + 16 * rem, row.top, 0, row.height);
			},
		};
	}, []);
	return (
		<Popover onOpenChange={setOpen} open={open}>
			<PopoverTrigger
				aria-label={bellLabel(unread)}
				className={cn(
					"rail-row h-12 text-[19px] leading-6",
					FOCUS,
					active && "font-bold"
				)}
				data-active={active || undefined}
				ref={trigger}
				style={order(index)}
				title={title}
			>
				<span className={ICON_BOX}>
					<RowIcon
						active={active}
						badge={unread || undefined}
						bell
						icon={icon}
					/>
				</span>
				<span className="rail-label">{title}</span>
				<QuietCount count={unread} rail />
			</PopoverTrigger>
			<PopoverContent
				align="start"
				alignOffset={-8}
				anchor={anchor}
				className="w-[22rem] gap-0 overflow-hidden p-0"
				side="right"
				sideOffset={12}
			>
				<NotificationsPanel onNavigate={() => setOpen(false)} unread={unread} />
			</PopoverContent>
		</Popover>
	);
}
