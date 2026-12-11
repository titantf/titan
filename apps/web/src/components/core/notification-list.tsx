"use client";

// The notifications page's list: rows grouped by day, a coloured icon per
// category, read and unread toggles, the empty states and the skeleton.
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import type {
	InfiniteData,
	UseInfiniteQueryResult,
} from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import {
	BellOffIcon,
	CheckCheckIcon,
	CheckIcon,
	InboxIcon,
	SearchXIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode, RefObject } from "react";
import { RelativeTime } from "@/components/site/relative-time";
import type { CursorPage } from "@/lib/types";

import { categoryOf, TILE, tileStyle } from "./notification-categories";
import type { NotificationView } from "./notification-view";
import { groupByDay } from "./notification-view";
import type { CoreNotification } from "./types";

export function NotificationList({
	list,
	view,
	anyFilter,
	onClear,
	onMark,
	endRef,
}: {
	list: UseInfiniteQueryResult<InfiniteData<CursorPage<CoreNotification>>>;
	view: NotificationView;
	anyFilter: boolean;
	onClear: () => void;
	onMark: (id: string, read: boolean) => void;
	endRef: RefObject<HTMLDivElement | null>;
}) {
	const items = list.data?.pages.flatMap((p) => p.items) ?? [];
	const groups = groupByDay(items);
	return (
		<>
			{list.isPending ? <ListSkeleton /> : null}

			{list.isError && items.length === 0 ? (
				<EmptyState
					action={
						<Button
							onClick={() => list.refetch()}
							size="sm"
							variant="secondary"
						>
							Try again
						</Button>
					}
					icon={BellOffIcon}
					title="Couldn't load notifications"
				/>
			) : null}

			{list.isSuccess && items.length === 0 ? (
				<EmptyState
					action={
						anyFilter ? (
							<Button onClick={onClear} size="sm" variant="secondary">
								Show everything
							</Button>
						) : null
					}
					description={emptyDescription(view)}
					icon={emptyIcon(view)}
					title={emptyTitle(view)}
				/>
			) : null}

			<div
				className={cn(
					"space-y-6 transition-opacity",
					list.isPlaceholderData && "opacity-60"
				)}
			>
				{groups.map((group) => (
					<section aria-label={group.label} key={group.label}>
						<h2 className="font-display text-muted-foreground mb-2 px-1 text-[11px] font-extrabold tracking-[0.08em] uppercase">
							{group.label}
						</h2>
						<ul className="space-y-1">
							{group.items.map((n) => (
								<li key={n.id}>
									<NotificationRow
										item={n}
										onOpen={() => {
											if (!n.read) {
												onMark(n.id, true);
											}
										}}
										onToggleRead={() => onMark(n.id, !n.read)}
										query={view.q}
									/>
								</li>
							))}
						</ul>
					</section>
				))}
			</div>

			<div ref={endRef} />
			{list.hasNextPage ? (
				<div className="flex justify-center">
					<Button
						disabled={list.isFetchingNextPage}
						onClick={() => list.fetchNextPage()}
						size="sm"
						variant="ghost"
					>
						{list.isFetchingNextPage ? "Loading…" : "Load more"}
					</Button>
				</div>
			) : null}
			{list.isSuccess && items.length > 0 && !list.hasNextPage ? (
				<p className="text-muted-foreground py-2 text-center text-xs">
					That's everything.
				</p>
			) : null}
		</>
	);
}

function emptyIcon(view: NotificationView): LucideIcon {
	if (view.q) {
		return SearchXIcon;
	}
	return view.unread ? CheckCheckIcon : InboxIcon;
}

function emptyTitle(view: NotificationView) {
	if (view.q) {
		return "No matches";
	}
	if (view.unread) {
		return "You're all caught up";
	}
	if (view.category) {
		return `No ${categoryOf(view.category).label.toLowerCase()} notifications`;
	}
	return "No notifications yet";
}

function emptyDescription(view: NotificationView) {
	if (view.q) {
		return `Nothing mentions "${view.q}"${view.year ? ` in ${view.year}` : ""}.`;
	}
	if (view.unread) {
		return "Nothing new here. Old ones are under All.";
	}
	if (view.year) {
		return `Nothing from ${view.year} here.`;
	}
	return "Trades, replies, rewards and announcements show up here.";
}

function NotificationRow({
	item: n,
	onOpen,
	onToggleRead,
	query,
}: {
	item: CoreNotification;
	onOpen: () => void;
	onToggleRead: () => void;
	query?: string;
}) {
	const meta = categoryOf(n.category);
	const Icon = meta.icon;
	const content = (
		<>
			<span
				aria-hidden="true"
				className={cn(TILE, "mt-0.5 size-10 rounded-xl")}
				style={tileStyle(meta.hue)}
			>
				<Icon className="size-5" />
			</span>
			<span className="min-w-0 flex-1">
				<span className="flex items-baseline gap-2">
					<span
						className={cn(
							"min-w-0 truncate text-[15px]",
							n.read ? "text-foreground/80 font-medium" : "font-semibold"
						)}
					>
						{n.read ? null : <span className="sr-only">Unread: </span>}
						<Highlight query={query} text={n.title || n.type} />
					</span>
				</span>
				{n.message ? (
					<span className="text-muted-foreground mt-0.5 line-clamp-2 block text-sm leading-snug">
						<Highlight query={query} text={n.message} />
					</span>
				) : null}
				<span className="text-muted-foreground mt-1.5 flex items-center gap-2 text-xs">
					<span
						className="font-display text-[10px] font-extrabold tracking-[0.08em] text-[oklch(0.52_0.17_var(--tile-h))] uppercase dark:text-[oklch(0.84_0.13_var(--tile-h))]"
						style={tileStyle(meta.hue)}
					>
						{meta.label}
					</span>
					<span aria-hidden="true">·</span>
					<RelativeTime date={n.createdAt} withTitle />
				</span>
			</span>
		</>
	);
	const mainClass =
		"flex min-w-0 flex-1 gap-3.5 rounded-xl py-3 pl-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring";
	return (
		<div
			className={cn(
				"group relative flex items-start rounded-xl transition-colors",
				n.read ? "hover:bg-muted/60" : "bg-brand/[0.07] hover:bg-brand/[0.12]"
			)}
		>
			{n.href ? (
				<Link className={mainClass} href={n.href as Route} onClick={onOpen}>
					{content}
				</Link>
			) : (
				<button className={mainClass} onClick={onOpen} type="button">
					{content}
				</button>
			)}
			<div className="flex shrink-0 items-center gap-1 py-3 pr-2 pl-1">
				<button
					aria-label={n.read ? "Mark as unread" : "Mark as read"}
					className={cn(
						"text-muted-foreground flex size-8 items-center justify-center rounded-full transition-[opacity,background-color,color] outline-none",
						"hover:bg-background hover:text-foreground focus-visible:ring-ring focus-visible:opacity-100 focus-visible:ring-2",
						"md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
					)}
					onClick={onToggleRead}
					title={n.read ? "Mark as unread" : "Mark as read"}
					type="button"
				>
					{n.read ? (
						<span className="size-2.5 rounded-full ring-2 ring-current" />
					) : (
						<CheckIcon className="size-4" />
					)}
				</button>
				{n.read ? (
					<span aria-hidden="true" className="size-2" />
				) : (
					<span aria-hidden="true" className="bg-brand size-2 rounded-full" />
				)}
			</div>
		</div>
	);
}

/** Marks the search words in a line. */
function Highlight({ text, query }: { text: string; query?: string }) {
	const q = query?.trim();
	if (!q) {
		return <>{text}</>;
	}
	const lower = text.toLowerCase();
	const needle = q.toLowerCase();
	const parts: ReactNode[] = [];
	let from = 0;
	let at = lower.indexOf(needle);
	while (at !== -1) {
		parts.push(text.slice(from, at));
		parts.push(
			<mark className="bg-brand/30 text-foreground rounded-sm px-0.5" key={at}>
				{text.slice(at, at + q.length)}
			</mark>
		);
		from = at + q.length;
		at = lower.indexOf(needle, from);
	}
	parts.push(text.slice(from));
	return <>{parts}</>;
}

function EmptyState({
	icon: Icon,
	title,
	description,
	action,
}: {
	icon: LucideIcon;
	title: string;
	description?: string;
	action?: ReactNode;
}) {
	return (
		<div className="bg-muted/40 flex flex-col items-center gap-3 rounded-2xl px-6 py-14 text-center">
			<span
				aria-hidden="true"
				className={cn(TILE, "size-14 rounded-2xl")}
				style={tileStyle(222)}
			>
				<Icon className="size-7" />
			</span>
			<div className="space-y-1">
				<p className="font-display text-lg font-bold">{title}</p>
				{description ? (
					<p className="text-muted-foreground max-w-sm text-sm">
						{description}
					</p>
				) : null}
			</div>
			{action}
		</div>
	);
}

function ListSkeleton() {
	return (
		<div className="space-y-1">
			{["a", "b", "c", "d", "e"].map((key) => (
				<div className="flex gap-3.5 px-3 py-3" key={key}>
					<Skeleton className="size-10 shrink-0 rounded-xl" />
					<div className="flex-1 space-y-2">
						<Skeleton className="h-4 w-2/5" />
						<Skeleton className="h-3.5 w-4/5" />
						<Skeleton className="h-3 w-24" />
					</div>
				</div>
			))}
		</div>
	);
}
