"use client";

import { Button } from "@hype/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";
import { useState } from "react";

import { RingingBell, useRises } from "@/components/core/micro/ringing-bell";
import { useNoticeToasts } from "@/components/notify/system-notice";

import { bellLabel } from "./bell-label";

export { bellLabel } from "./bell-label";

// The list loads on first open, so the shell does not carry it.
const NotificationsPanel = dynamic(
	() => import("./notifications-panel").then((m) => m.NotificationsPanel),
	{ loading: () => <Skeleton className="m-3 h-40" /> }
);

/** The bell of the phone top bar: a popover with the latest notifications. */
export function NotificationsBell({ unread }: { unread: number }) {
	const [open, setOpen] = useState(false);
	const rises = useRises(unread);
	useNoticeToasts(unread);

	return (
		<Popover onOpenChange={setOpen} open={open}>
			<PopoverTrigger
				render={
					<Button
						aria-label={bellLabel(unread)}
						className="relative"
						size="icon-sm"
						variant="ghost"
					/>
				}
			>
				<RingingBell unread={unread} />
				{unread > 0 ? (
					<span
						aria-hidden="true"
						className="badge-pop absolute top-0.5 right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-foreground px-1 font-semibold text-[9px] text-background tabular-nums"
						data-pop={rises > 0 ? "" : undefined}
						key={rises}
					>
						{unread > 99 ? "99+" : String(unread)}
					</span>
				) : null}
			</PopoverTrigger>
			<PopoverContent
				align="end"
				className="max-h-(--available-height) w-[min(22rem,calc(100vw-1.5rem))] gap-0 overflow-hidden p-0"
			>
				<NotificationsPanel onNavigate={() => setOpen(false)} unread={unread} />
			</PopoverContent>
		</Popover>
	);
}
