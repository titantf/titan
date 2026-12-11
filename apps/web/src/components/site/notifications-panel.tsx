"use client";

/**
 * The list inside the notifications popover (rail row and phone top bar):
 * the latest unread notifications first, a switch to all recent ones, mark
 * all read, and a link to the full page. Opening a notification marks it
 * read; just opening the popover does not.
 */
import { Button } from "@hype/ui/components/button";
import { PopoverTitle } from "@hype/ui/components/popover";
import { ScrollArea } from "@hype/ui/components/scroll-area";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightIcon, BellIcon, CheckCheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";
import { noticeKicker } from "@/components/notify/game-look";
import { NOTICE_ICON } from "@/components/notify/system-notice";
import { RelativeTime } from "@/components/site/relative-time";
import { SkeletonOf } from "@/components/site/skullet";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import type { CursorPage, NotificationItem } from "@/lib/types";

/** How many rows the popover shows; the page has the rest. */
export const POPOVER_LIMIT = 8;

type View = "unread" | "all";

const sampleNotification = (
	n: number,
	category: string,
	title: string,
	message: string
): NotificationItem => ({
	category,
	createdAt: "2026-12-10T12:00:00.000Z",
	href: null,
	id: `sample-notification-${n}`,
	message,
	read: n > 2,
	title,
	type: category,
	viewed: n > 2,
});

/** Layout only: five rows with titles and messages of the usual length. Never shown. */
const SAMPLE_NOTIFICATIONS: NotificationItem[] = [
	sampleNotification(
		0,
		"forum",
		"New reply to your thread",
		"Someone replied to your thread about the winter update."
	),
	sampleNotification(
		1,
		"trading",
		"Trade offer accepted",
		"Your offer for a Strange Rocket Launcher went through."
	),
	sampleNotification(
		2,
		"activity",
		"Someone liked your post",
		"Your post on the activity feed got a new like."
	),
	sampleNotification(
		3,
		"market",
		"Your listing sold",
		"A Team Captain sold on the marketplace."
	),
	sampleNotification(
		4,
		"items",
		"You got a drop",
		"A new item landed in your backpack after your last game."
	),
];

const errorText = (error: unknown) =>
	error instanceof ApiError ? error.message : "Something went wrong.";

export function NotificationsPanel({
	unread,
	onNavigate,
}: {
	unread: number;
	/** Called when a link in the panel is followed, to close the popover. */
	onNavigate: () => void;
}) {
	// Unread first; with nothing unread, the latest ones instead of an empty box.
	const [view, setView] = useState<View>(unread > 0 ? "unread" : "all");
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();

	const list = useQuery({
		queryFn: () =>
			api.get<CursorPage<NotificationItem>>("/api/core/notifications", {
				limit: POPOVER_LIMIT,
				unread: view === "unread" ? "1" : undefined,
			}),
		queryKey: ["core", "notifications", "popover", view],
	});

	const refresh = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: ["core", "notifications"] }),
			invalidateMe(),
		]);
	const markAll = useMutation({
		mutationFn: () => api.post("/api/core/notifications/read", { all: true }),
		onError: (error) => toast.error(errorText(error)),
		onSuccess: refresh,
	});
	const markOne = useMutation({
		mutationFn: (id: string) =>
			api.post("/api/core/notifications/read", { ids: [id] }),
		onSuccess: refresh,
	});

	const items = list.data?.items ?? [];
	const open = (n: NotificationItem) => {
		if (!n.read) {
			markOne.mutate(n.id);
		}
	};

	return (
		<div className="flex min-h-0 flex-col">
			<div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-2">
				<PopoverTitle className="font-display text-base font-bold">
					Notifications
				</PopoverTitle>
				<Button
					disabled={unread === 0 || markAll.isPending}
					onClick={() => markAll.mutate()}
					size="xs"
					variant="ghost"
				>
					<CheckCheckIcon />
					Mark all read
				</Button>
			</div>

			<fieldset className="bg-muted mx-3.5 mb-2 grid grid-cols-2 gap-1 rounded-full border-0 p-0.5">
				<legend className="sr-only">Show</legend>
				<ViewButton
					active={view === "unread"}
					onClick={() => setView("unread")}
				>
					Unread
					{unread > 0 ? (
						<span className="bg-brand text-brand-foreground rounded-full px-1.5 text-[10px] leading-4 font-bold tabular-nums">
							{unread > 99 ? "99+" : String(unread)}
						</span>
					) : null}
				</ViewButton>
				<ViewButton active={view === "all"} onClick={() => setView("all")}>
					All
				</ViewButton>
			</fieldset>

			{/* The height cap goes on the viewport: on the root it would not scroll,
			    and the rows would run over the footer. */}
			<ScrollArea className="overflow-hidden border-t [&>[data-slot=scroll-area-viewport]]:max-h-[min(26rem,55vh)]">
				{list.isError ? (
					<div className="text-muted-foreground space-y-2 p-6 text-center text-sm">
						<p>Couldn't load notifications.</p>
						<Button onClick={() => list.refetch()} size="xs" variant="outline">
							Try again
						</Button>
					</div>
				) : null}

				{list.isSuccess && items.length === 0 ? (
					<div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
						<span
							aria-hidden="true"
							className="bg-muted flex size-10 items-center justify-center rounded-full"
						>
							<CheckCheckIcon className="text-muted-foreground size-5" />
						</span>
						<p className="text-sm font-medium">
							{view === "unread"
								? "You're all caught up"
								: "No notifications yet"}
						</p>
						{view === "unread" ? (
							<Button onClick={() => setView("all")} size="xs" variant="ghost">
								Show recent ones
							</Button>
						) : null}
					</div>
				) : null}

				{list.isPending || items.length > 0 ? (
					<SkeletonOf
						data={list.isPending ? null : items}
						label="Loading notifications"
						sample={SAMPLE_NOTIFICATIONS}
					>
						{(rows) => (
							<ul className="divide-y">
								{rows.map((n) => (
									<li key={n.id}>
										<NotificationRow
											item={n}
											onNavigate={onNavigate}
											onOpen={() => open(n)}
										/>
									</li>
								))}
							</ul>
						)}
					</SkeletonOf>
				) : null}
			</ScrollArea>

			<Link
				className="hover:bg-muted focus-visible:bg-muted flex items-center justify-center gap-1.5 border-t px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none"
				href="/notifications"
				onClick={onNavigate}
			>
				View all notifications
				<ArrowRightIcon aria-hidden="true" className="size-3.5" />
			</Link>
		</div>
	);
}

function ViewButton({
	active,
	children,
	onClick,
}: {
	active: boolean;
	children: ReactNode;
	onClick: () => void;
}) {
	return (
		<button
			aria-pressed={active}
			className={cn(
				"flex h-7 items-center justify-center gap-1.5 rounded-full text-xs font-medium transition-colors",
				"focus-visible:ring-ring outline-none focus-visible:ring-2",
				active
					? "bg-background text-foreground shadow-sm"
					: "text-muted-foreground hover:text-foreground"
			)}
			onClick={onClick}
			type="button"
		>
			{children}
		</button>
	);
}

function NotificationRow({
	item: n,
	onOpen,
	onNavigate,
}: {
	item: NotificationItem;
	onOpen: () => void;
	onNavigate: () => void;
}) {
	const Icon = NOTICE_ICON[n.category] ?? BellIcon;
	const body = (
		<>
			<span
				aria-hidden="true"
				className={cn(
					"mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg",
					n.read
						? "bg-muted text-muted-foreground"
						: "bg-brand/15 text-brand-text"
				)}
			>
				<Icon className="size-[18px]" />
			</span>
			<span className="min-w-0 flex-1">
				<span className="flex items-baseline justify-between gap-2">
					<span
						className={cn(
							"truncate text-sm",
							n.read ? "text-foreground/80 font-medium" : "font-semibold"
						)}
					>
						{n.read ? null : <span className="sr-only">Unread: </span>}
						{n.title || n.type}
					</span>
					<RelativeTime
						className="text-muted-foreground shrink-0 text-xs"
						date={n.createdAt}
					/>
				</span>
				{n.message ? (
					<span className="text-muted-foreground mt-0.5 line-clamp-2 block text-xs leading-snug">
						{n.message}
					</span>
				) : null}
				<span className="font-display text-muted-foreground mt-1 block text-[10px] font-extrabold tracking-[0.08em] uppercase">
					{noticeKicker(n.category)}
				</span>
			</span>
			{n.read ? null : (
				<span
					aria-hidden="true"
					className="bg-brand mt-2 size-2 shrink-0 rounded-full"
				/>
			)}
		</>
	);
	const rowClass = cn(
		"hover:bg-muted/70 flex w-full gap-3 px-3.5 py-3 text-left transition-colors",
		"focus-visible:bg-muted outline-none",
		!n.read && "bg-muted/35"
	);
	if (n.href) {
		return (
			<Link
				className={rowClass}
				href={n.href as Route}
				onClick={() => {
					onOpen();
					onNavigate();
				}}
				prefetch={false}
			>
				{body}
			</Link>
		);
	}
	return (
		<button className={rowClass} onClick={onOpen} type="button">
			{body}
		</button>
	);
}
