"use client";

/**
 * TF2-style system notices: the panel that slides in at the corner, like the
 * game's notification tray ("Trade offer received", "You have a new item").
 * A notice shows when a new notification arrives while you are on the site;
 * the bell keeps the full list. Showing one does not mark it read.
 */
import { cn } from "@hype/ui/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import {
	ArrowLeftRightIcon,
	BellIcon,
	DicesIcon,
	GiftIcon,
	HeartIcon,
	LifeBuoyIcon,
	MessagesSquareIcon,
	ShoppingBagIcon,
	StoreIcon,
	UsersIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import type { CursorPage, NotificationItem } from "@/lib/types";

import {
	GAME_BODY,
	GAME_BUTTON,
	GAME_BUTTON_MAIN,
	GAME_KICKER,
	GAME_PANEL,
	GAME_TITLE,
	noticeKicker,
} from "./game-look";

/** One icon per notification category; the bell list uses the same set. */
export const NOTICE_ICON: Record<string, LucideIcon> = {
	activity: HeartIcon,
	casino: DicesIcon,
	forum: MessagesSquareIcon,
	items: GiftIcon,
	market: StoreIcon,
	store: ShoppingBagIcon,
	support: LifeBuoyIcon,
	team: UsersIcon,
	trading: ArrowLeftRightIcon,
};

/** How long a notice stays, unless the pointer is on it. */
export const NOTICE_MS = 8000;

/** At most this many notices at once; the rest wait in the bell. */
const MAX_AT_ONCE = 3;

export type NoticeContent = Pick<
	NotificationItem,
	"category" | "href" | "message" | "title" | "type"
>;

export function SystemNotice({
	notice,
	onClose,
}: {
	notice: NoticeContent;
	onClose: () => void;
}) {
	const Icon = NOTICE_ICON[notice.category] ?? BellIcon;
	return (
		<div
			className={cn(
				"w-[min(22rem,calc(100vw-2rem))] rounded-xl p-3.5",
				GAME_PANEL
			)}
		>
			<div className="flex items-start gap-3">
				<span
					aria-hidden="true"
					className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#776b5f]/50"
				>
					<Icon className="size-[18px]" />
				</span>
				<div className="min-w-0 flex-1">
					<p className={GAME_KICKER}>{noticeKicker(notice.category)}</p>
					<p className={cn(GAME_TITLE, "mt-0.5 text-sm leading-snug")}>
						{notice.title || notice.type}
					</p>
					{notice.message ? (
						<p
							className={cn(
								GAME_BODY,
								"mt-1 line-clamp-3 text-[13px] leading-snug"
							)}
						>
							{notice.message}
						</p>
					) : null}
				</div>
			</div>
			<div className="mt-3 flex justify-end gap-2">
				<button className={GAME_BUTTON} onClick={onClose} type="button">
					Dismiss
				</button>
				{notice.href ? (
					<Link
						className={GAME_BUTTON_MAIN}
						href={notice.href as Route}
						onClick={onClose}
						prefetch={false}
					>
						View
					</Link>
				) : null}
			</div>
		</div>
	);
}

/** Show one notice in the corner. */
export function showSystemNotice(notice: NoticeContent) {
	toast.custom(
		(id) => <SystemNotice notice={notice} onClose={() => toast.dismiss(id)} />,
		{ duration: NOTICE_MS }
	);
}

/**
 * When the unread count goes up while the site is open, show the new
 * notifications as notices. Nothing shows on the first count after a page
 * load: what came while you were away waits in the bell (and new items get
 * their own window, found-items.tsx).
 */
export function useNoticeToasts(unread: number) {
	const queryClient = useQueryClient();
	const last = useRef<number | null>(null);
	const shown = useRef(new Set<string>());
	useEffect(() => {
		const before = last.current;
		last.current = unread;
		if (before === null || unread <= before) {
			return;
		}
		let cancelled = false;
		api
			.get<CursorPage<NotificationItem>>("/api/core/notifications", {
				limit: Math.min(MAX_AT_ONCE, unread - before),
			})
			.then((page) => {
				if (cancelled) {
					return;
				}
				for (const n of page.items) {
					if (n.read || shown.current.has(n.id)) {
						continue;
					}
					shown.current.add(n.id);
					if (n.category === "items") {
						// A new item opens the found-item window (found-items.tsx).
						queryClient.invalidateQueries({ queryKey: ["inventory", "found"] });
						continue;
					}
					showSystemNotice(n);
				}
			})
			.catch(() => {
				// A notice is a courtesy: the bell still has it.
			});
		return () => {
			cancelled = true;
		};
	}, [unread, queryClient]);
}
