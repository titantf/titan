"use client";

/**
 * Site notices: the toast that slides in when a new notification arrives
 * while you are on the site ("Trade offer received", "New like"). It is the
 * shared titan toast (ui toast-card.tsx): the category's icon in a badge of
 * its colour, the category above the title, and View when it links
 * somewhere. The bell keeps the full list. Showing one does not mark it read.
 */
import { INTERESTED_NOTICE } from "@hype/contracts/interested-limits";
import {
	EXPEDITION_BACK_NOTICE,
	expeditionBackTrip,
} from "@hype/contracts/pets/expeditions";
import { ToastCard, toastActionClass } from "@hype/ui/components/toast-card";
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
import { withCurrency } from "@/components/core/currency-amount";
import { categoryOf } from "@/components/core/notification-categories";
import {
	EXPEDITIONS_KEY,
	useCollectTrip,
} from "@/components/pets/expeditions/expeditions-api";
import { useOpenHref } from "@/hooks/use-feature-switches";
import { api } from "@/lib/api-client";
import { followOnPage } from "@/lib/follow-on-page";
import { serverAhead } from "@/lib/server-clock";
import { toast } from "@/lib/toast";
import { isToldHere } from "@/lib/told-here";
import type { CursorPage, NotificationItem } from "@/lib/types";

import { newNotices } from "./new-notices";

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

/** The pets are back (#6995): one press collects what they found. */
function CollectAction({
	onClose,
	tripId,
}: {
	onClose: () => void;
	tripId: string;
}) {
	const collect = useCollectTrip(onClose);
	return (
		<button
			className={toastActionClass}
			disabled={collect.isPending}
			onClick={() => collect.mutate({ tripId })}
			type="button"
		>
			Collect
		</button>
	);
}

export function SystemNotice({
	notice,
	onClose,
}: {
	notice: NoticeContent;
	onClose: () => void;
}) {
	const meta = categoryOf(notice.category);
	const href = useOpenHref(notice.href);
	const tripId = expeditionBackTrip(notice);
	const link = href ? (
		<Link
			className={toastActionClass}
			href={href as Route}
			onClick={(event) => {
				followOnPage(event, href);
				onClose();
			}}
			prefetch={false}
		>
			{notice.type === INTERESTED_NOTICE ? "Join" : "View"}
		</Link>
	) : undefined;
	return (
		<ToastCard
			action={
				tripId ? <CollectAction onClose={onClose} tripId={tripId} /> : link
			}
			badge={
				<NotificationTypeIcon
					fallback={NOTICE_ICON[notice.category] ?? BellIcon}
					type={notice.type}
				/>
			}
			description={withCurrency(notice.message || undefined)}
			eyebrow={meta.label}
			hue={meta.hue}
			title={withCurrency(notice.title || notice.type)}
		/>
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
 * their own window, found-items.tsx). The count also goes up when something is
 * marked as unread: what is older than this page is no news (#6673).
 */
export function useNoticeToasts(unread: number) {
	const queryClient = useQueryClient();
	const last = useRef<number | null>(null);
	const shown = useRef(new Set<string>());
	const openedAt = useRef(0);
	const open = useRef(false);
	useEffect(() => {
		openedAt.current ||= Date.now();
		open.current = true;
		return () => {
			open.current = false;
		};
	}, []);
	useEffect(() => {
		const before = last.current;
		last.current = unread;
		if (before === null || unread <= before) {
			return;
		}
		// A next change of the count does not stop this read: the notification it
		// is about would get no notice at all (#6674).
		api
			.get<CursorPage<NotificationItem>>("/api/core/notifications", {
				limit: MAX_AT_ONCE,
			})
			.then((page) => {
				if (!open.current) {
					return;
				}
				const since = openedAt.current + serverAhead();
				for (const n of newNotices(page.items, shown.current, since)) {
					shown.current.add(n.id);
					if (isToldHere(n)) {
						continue;
					}
					if (n.type === EXPEDITION_BACK_NOTICE) {
						queryClient.invalidateQueries({ queryKey: EXPEDITIONS_KEY });
					} else if (n.category === "items") {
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
	}, [unread, queryClient]);
}
