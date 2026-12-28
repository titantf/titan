import { Button } from "@hype/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRightIcon, BellIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import {
	categoryOf,
	formatCount,
	TILE,
	tileStyle,
} from "../lib/notification-categories";
import { keys, useCommand } from "../lib/queries";
import { saveChoice, savedChoice } from "../lib/saved-choice";
import { openSitePage } from "../lib/site-pages";
import { call, errorMessage } from "../lib/tauri";
import { formatDateTime, timeAgo, useTimeZone } from "../lib/time";
import type { NotificationItem } from "../lib/types";
import { CurrencyText } from "./currency-figure";

// The website's bell (apps/web/src/components/site/rail-notifications.tsx and
// notifications-panel.tsx) in the launcher's sidebar: the unread count on the
// bell, the latest notifications in a panel beside it, Unread or All, mark
// read, and the way to the full list on titan.tf.

const SHOWS = ["unread", "all"] as const;
type Show = (typeof SHOWS)[number];
const SHOW_KEY = "bell-show";

/** What a screen reader says for the bell. */
const bellLabel = (unread: number) =>
	unread > 0 ? `Notifications, ${formatCount(unread)} unread` : "Notifications";

function Row({
	item,
	onOpen,
}: {
	item: NotificationItem;
	onOpen: (item: NotificationItem) => void;
}) {
	const category = categoryOf(item.category);
	const zone = useTimeZone();
	const inner = (
		<>
			<span
				aria-hidden="true"
				className={cn(TILE, "size-9 rounded-xl [&_svg]:size-4")}
				style={tileStyle(category.hue)}
			>
				<category.icon />
			</span>
			<span className="min-w-0 flex-1">
				<span
					className={cn(
						"block text-sm leading-5",
						item.read ? "font-medium" : "font-bold"
					)}
				>
					<CurrencyText>{item.title}</CurrencyText>
					{item.read ? null : <span className="sr-only"> (unread)</span>}
				</span>
				{item.message ? (
					<span className="line-clamp-2 text-muted-foreground text-xs leading-4">
						<CurrencyText>{item.message}</CurrencyText>
					</span>
				) : null}
				<span
					className="mt-0.5 block text-[11px] text-muted-foreground leading-4"
					title={formatDateTime(item.createdAt, zone)}
				>
					{timeAgo(item.createdAt)}
				</span>
			</span>
			{item.read ? null : (
				<span
					aria-hidden="true"
					className="mt-1.5 size-2 shrink-0 rounded-full bg-brand"
				/>
			)}
		</>
	);
	const look = cn(
		"flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left",
		item.read ? "" : "bg-brand/[0.07]"
	);
	// A row does something only when it links somewhere or is still unread.
	if (!(item.href || !item.read)) {
		return <li className={look}>{inner}</li>;
	}
	return (
		<li>
			<button
				className={cn(
					look,
					"outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
					item.read ? "hover:bg-muted/60" : "hover:bg-brand/[0.12]"
				)}
				onClick={() => onOpen(item)}
				title={item.href ? "Open on titan.tf" : "Mark as read"}
				type="button"
			>
				{inner}
			</button>
		</li>
	);
}

function Empty({ children, title }: { children?: ReactNode; title: string }) {
	return (
		<li className="flex flex-col items-center gap-2 px-4 py-8 text-center">
			<span
				aria-hidden="true"
				className={cn(TILE, "size-11 rounded-2xl [&_svg]:size-5")}
				style={tileStyle(222)}
			>
				<BellIcon />
			</span>
			<span className="font-semibold text-sm">{title}</span>
			{children}
		</li>
	);
}

function Panel({ onDone, unread }: { onDone: () => void; unread: number }) {
	const [show, setShown] = useState<Show>(
		() => savedChoice(SHOW_KEY, SHOWS) ?? "unread"
	);
	const setShow = (next: Show) => {
		setShown(next);
		saveChoice(SHOW_KEY, next);
	};
	const notifications = useQuery({
		// An unread one can be older than the newest 20 (#4241).
		queryFn: () => call("get_notifications", { unread: show === "unread" }),
		queryKey: [...keys.notifications, show],
	});
	const markRead = useCommand("mark_notifications_read", [
		keys.notifications,
		keys.account,
	]);

	const items = notifications.data ?? [];
	const empty = notifications.data?.length === 0;

	const onOpen = (item: NotificationItem) => {
		if (!item.read) {
			markRead.mutate({ ids: [item.id] });
		}
		if (item.href) {
			openSitePage(item.href);
			onDone();
		}
	};

	return (
		<>
			<div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
				<PopoverTitle className="font-bold font-display text-base">
					Notifications
				</PopoverTitle>
				{unread > 0 ? (
					<Button
						busy={markRead.isPending}
						className="-mr-1.5 rounded-full"
						onClick={() => markRead.mutate({ all: true })}
						size="xs"
						variant="ghost"
					>
						Mark all read
					</Button>
				) : null}
			</div>
			<fieldset className="mx-3 flex rounded-full bg-muted p-0.5">
				<legend className="sr-only">Show</legend>
				{SHOWS.map((key) => (
					<button
						aria-pressed={show === key}
						className={cn(
							"flex h-7 flex-1 items-center justify-center gap-1.5 rounded-full font-medium text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
							show === key
								? "bg-background shadow-sm"
								: "text-muted-foreground hover:text-foreground"
						)}
						key={key}
						onClick={() => setShow(key)}
						type="button"
					>
						{key === "unread" ? "Unread" : "All"}
						{key === "unread" && unread > 0 ? (
							<span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 font-bold text-[10px] text-brand-foreground leading-none">
								{formatCount(unread)}
							</span>
						) : null}
					</button>
				))}
			</fieldset>
			<ul className="max-h-[min(22rem,calc(100vh-17rem))] space-y-0.5 overflow-y-auto px-1.5 pt-2 pb-1.5">
				{items.map((n) => (
					<Row item={n} key={n.id} onOpen={onOpen} />
				))}
				{notifications.isError ? (
					<li
						className="flex flex-col items-center gap-2 px-4 py-6 text-center"
						role="alert"
					>
						<span className="font-semibold text-sm">
							Couldn't load notifications.
						</span>
						<span className="text-muted-foreground text-xs">
							{errorMessage(notifications.error)}
						</span>
						<Button
							className="rounded-full"
							onClick={() => notifications.refetch()}
							size="sm"
							variant="secondary"
						>
							Try again
						</Button>
					</li>
				) : null}
				{empty && show === "all" ? (
					<Empty title="No notifications yet" />
				) : null}
				{empty && show === "unread" ? (
					<Empty title="You're all caught up">
						<Button
							className="rounded-full"
							onClick={() => setShow("all")}
							size="sm"
							variant="secondary"
						>
							Show recent ones
						</Button>
					</Empty>
				) : null}
				{notifications.isPending
					? ["a", "b", "c"].map((key) => (
							<li className="flex items-center gap-2.5 px-2.5 py-2.5" key={key}>
								<Skeleton className="size-9 rounded-xl" />
								<span className="flex-1 space-y-1.5">
									<Skeleton className="h-3.5 w-2/5" />
									<Skeleton className="h-3 w-4/5" />
								</span>
							</li>
						))
					: null}
			</ul>
			<div className="p-1.5 pt-0">
				<button
					className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl font-medium text-sm outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
					onClick={() => {
						openSitePage("/notifications");
						onDone();
					}}
					type="button"
				>
					View all notifications
					<ArrowRightIcon aria-hidden="true" className="size-4" />
				</button>
			</div>
		</>
	);
}

/** The bell beside the account row, with the unread count on it. */
export function NotificationsBell({ unread }: { unread: number }) {
	const [open, setOpen] = useState(false);
	return (
		<Popover onOpenChange={setOpen} open={open}>
			<PopoverTrigger
				render={
					<Button
						aria-label={bellLabel(unread)}
						className="relative size-9 shrink-0 rounded-full"
						size="icon"
						variant="ghost"
					/>
				}
			>
				<BellIcon />
				{unread > 0 ? (
					<span
						aria-hidden="true"
						className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 font-bold text-[10px] text-brand-foreground leading-none"
					>
						{formatCount(unread)}
					</span>
				) : null}
			</PopoverTrigger>
			<PopoverContent
				align="end"
				className="w-[22rem] gap-0 rounded-2xl p-0"
				collisionPadding={12}
				side="right"
				sideOffset={14}
			>
				<Panel onDone={() => setOpen(false)} unread={unread} />
			</PopoverContent>
		</Popover>
	);
}
