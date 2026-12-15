"use client";

/**
 * Site notices: the card that slides in when a new notification arrives
 * while you are on the site ("Trade offer received", "New like"). It wears
 * the site theme (popover card, the bell list's coloured category tile, the
 * site's buttons), so it follows light and dark like the rest of the page.
 * The bell keeps the full list. Showing one does not mark it read.
 */
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import {
	ArrowLeftRightIcon,
	BellIcon,
	DicesIcon,
	GiftIcon,
	HeartIcon,
	LifeBuoyIcon,
	type LucideIcon,
	MessagesSquareIcon,
	ShoppingBagIcon,
	StoreIcon,
	UsersIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { NotificationTypeIcon } from "@/components/birthday/gifts/notice-icon";
import {
	categoryOf,
	TILE,
	tileStyle,
} from "@/components/core/notification-categories";
import { useOpenHref } from "@/hooks/use-feature-switches";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import type { CursorPage, NotificationItem } from "@/lib/types";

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
	const meta = categoryOf(notice.category);
	const href = useOpenHref(notice.href);
	return (
		<div className="w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-popover p-3.5 text-popover-foreground shadow-[0_12px_32px_-10px_rgb(0_0_0/0.45)]">
			<div className="flex items-start gap-3">
				<span
					aria-hidden="true"
					className={cn(TILE, "mt-0.5 size-9 rounded-xl")}
					style={tileStyle(meta.hue)}
				>
					<NotificationTypeIcon
						className="size-[18px]"
						fallback={NOTICE_ICON[notice.category] ?? BellIcon}
						type={notice.type}
					/>
				</span>
				<div className="min-w-0 flex-1">
					<p className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wide">
						{meta.label}
					</p>
					<p className="mt-0.5 font-semibold text-sm leading-snug">
						{notice.title || notice.type}
					</p>
					{notice.message ? (
						<p className="mt-1 line-clamp-3 text-[13px] text-muted-foreground leading-snug">
							{notice.message}
						</p>
					) : null}
				</div>
			</div>
			<div className="mt-3 flex justify-end gap-2">
				<button
					className={buttonVariants({ size: "sm", variant: "secondary" })}
					onClick={onClose}
					type="button"
				>
					Dismiss
				</button>
				{href ? (
					<Link
						className={buttonVariants({ size: "sm" })}
						href={href as Route}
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
