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
import { useState } from "react";

import { isActivePath } from "@/config/nav";

import { bellLabel } from "./bell-label";
import {
	FOCUS,
	ICON_BOX,
	order,
	QuietCount,
	RAIL_MENU,
	RowIcon,
	useRailAnchor,
} from "./nav-row";

// The list loads on first open, so the shell does not carry it.
const NotificationsPanel = dynamic(
	() => import("./notifications-panel").then((m) => m.NotificationsPanel),
	{ loading: () => <Skeleton className="m-3 h-40" /> }
);

/**
 * The rail's Notifications row: a button that opens the latest notifications
 * right beside the closed rail, top aligned with the row, with a link to the
 * full page. The rail stays closed while it is open (`useRailAnchor`).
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
	const { anchor, ref } = useRailAnchor<HTMLButtonElement>();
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
				data-rail-menu=""
				ref={ref}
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
				{...RAIL_MENU}
				anchor={anchor}
				className="max-h-(--available-height) w-[22rem] gap-0 overflow-hidden p-0"
			>
				<NotificationsPanel onNavigate={() => setOpen(false)} unread={unread} />
			</PopoverContent>
		</Popover>
	);
}
