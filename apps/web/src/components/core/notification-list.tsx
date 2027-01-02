"use client";

// The notifications page's list: rows grouped by day, the acting player's
// face (or a coloured icon per category for system rows), one sentence per
// row ("Ana", "liked your comment", the quote), likes on one thing folded into
// one row, several of a kind by one player into a row that opens, read and
// unread toggles, the empty states and the skeleton.
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import type {
	InfiniteData,
	UseInfiniteQueryResult,
} from "@tanstack/react-query";
import {
	BellOffIcon,
	CheckCheckIcon,
	CheckIcon,
	InboxIcon,
	type LucideIcon,
	SearchXIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode, RefObject } from "react";
import { NotificationTypeIcon } from "@/components/birthday/gifts/notice-icon";
import { PartyInviteAnswer } from "@/components/chat/party-invite-answer";
import { CurrencyText } from "@/components/core/currency-amount";
import type { CoreNotification } from "@/components/core/types";
import { GuildNoticeAnswer } from "@/components/guilds/guild-notice-answer";
import { TripBackAnswer } from "@/components/pets/expeditions/trip-back-answer";
import { InterestedAnswer } from "@/components/servers/interested/interested-answer";
import { MoreSkeleton } from "@/components/site/load-more";
import { QueryError } from "@/components/site/query-state";
import { useOpenHref } from "@/hooks/use-feature-switches";
import { useHydrated } from "@/hooks/use-hydrated";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import type { CursorPage } from "@/lib/types";
import { ActorFace, NotificationBody } from "./notification-actor";
import { notificationRows, rowLabel } from "./notification-bundles";
import { categoryOf, TILE, tileStyle } from "./notification-categories";
import type { NotificationEntry } from "./notification-groups";
import { NotificationParts, useBundleOpen } from "./notification-parts";
import { notificationText } from "./notification-text";
import { groupByDay, type NotificationView } from "./notification-view";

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
	onMark: (ids: string[], read: boolean) => void;
	endRef: RefObject<HTMLDivElement | null>;
}) {
	const items = list.data?.pages.flatMap((p) => p.items) ?? [];
	const zone = useViewerZone();
	const groups = groupByDay(items, useHydrated() ? zone : null);
	const moreFailed = list.isFetchNextPageError && !list.isFetchingNextPage;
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
							<Button
								onClick={(event) => {
									keepFocusNear(event);
									onClear();
								}}
								size="sm"
								variant="secondary"
							>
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
						<h2 className="mb-2 px-1 font-display font-extrabold text-[11px] text-muted-foreground uppercase tracking-[0.08em]">
							{group.label}
						</h2>
						<ul className="space-y-1">
							{notificationRows(group.items).map((entry) => (
								<li key={entry.item.id}>
									<NotificationRow
										entry={entry}
										onOpen={(opened) => {
											if (!opened.read) {
												onMark(opened.ids, true);
											}
										}}
										onToggleRead={() => onMark(entry.ids, !entry.read)}
										query={view.q}
									/>
								</li>
							))}
						</ul>
					</section>
				))}
			</div>

			<div ref={endRef} />
			{list.isFetchingNextPage ? (
				<MoreSkeleton label="Loading more notifications" />
			) : null}
			{moreFailed ? (
				<QueryError
					error={list.error}
					onRetry={() => list.fetchNextPage()}
					title="Couldn't load more notifications"
				/>
			) : null}
			{list.hasNextPage && !list.isFetchingNextPage && !moreFailed ? (
				<div className="flex justify-center">
					<Button onClick={() => list.fetchNextPage()} variant="outline">
						Load more
					</Button>
				</div>
			) : null}
			{list.isSuccess && items.length > 0 && !list.hasNextPage ? (
				<p className="py-2 text-center text-muted-foreground text-xs">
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
	entry,
	onOpen,
	onToggleRead,
	query,
}: {
	entry: NotificationEntry;
	/** Called with the row, or with the one of its parts that was opened. */
	onOpen: (opened: NotificationEntry) => void;
	onToggleRead: () => void;
	query?: string;
}) {
	const n = entry.item;
	const meta = categoryOf(n.category);
	const Icon = meta.icon;
	const href = useOpenHref(n.href);
	const sentence = notificationText(entry);
	const { bundle } = entry;
	const [open, toggle] = useBundleOpen(entry.ids);
	const openRow = () => onOpen(entry);
	const marked = (text: string) => <Highlight query={query} text={text} />;
	const lead =
		n.actor && entry.actors.length < 2 ? (
			<ActorFace
				actor={n.actor}
				badgeClassName="bg-[oklch(0.6_0.16_var(--tile-h))] text-white ring-background"
				badgeStyle={tileStyle(meta.hue)}
				className="size-10"
				icon={Icon}
				named={sentence.lead.kind === "players"}
			/>
		) : (
			<span
				aria-hidden="true"
				className={cn(TILE, "mt-0.5 size-10 rounded-xl")}
				style={tileStyle(meta.hue)}
			>
				<NotificationTypeIcon
					className="size-5"
					fallback={Icon}
					type={n.type}
				/>
			</span>
		);
	// The row's link lies under the content, so the player links inside it
	// stay links of their own (no link in a link).
	const label = rowLabel(entry);
	const hit =
		"absolute inset-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring";
	return (
		<div
			className={cn(
				"group relative flex items-start rounded-xl transition-colors",
				entry.read
					? "hover:bg-muted/60"
					: "bg-brand/[0.07] hover:bg-brand/[0.12]"
			)}
		>
			<div className="relative flex min-w-0 flex-1 py-3 pl-3">
				{href && !bundle ? (
					<Link
						aria-label={label}
						className={hit}
						href={href as Route}
						onClick={openRow}
					/>
				) : (
					<button
						aria-expanded={bundle ? open : undefined}
						aria-label={label}
						className={hit}
						onClick={bundle ? toggle : openRow}
						type="button"
					/>
				)}
				<div className="pointer-events-none flex min-w-0 flex-1 gap-3.5">
					{lead}
					<div className="min-w-0 flex-1">
						<NotificationBody
							entry={entry}
							open={open}
							ringClassName="ring-background"
							sentence={sentence}
							size="page"
							text={marked}
						/>
						{bundle && open ? (
							<NotificationParts
								onOpen={onOpen}
								parts={bundle.parts}
								size="page"
								text={marked}
							/>
						) : null}
						<GuildNoticeAnswer notice={n} onAnswered={openRow} />
						<PartyInviteAnswer notice={n} onAnswered={openRow} />
						<InterestedAnswer notice={n} onAnswered={openRow} />
						<TripBackAnswer notice={n} onAnswered={openRow} />
					</div>
				</div>
			</div>
			<div className="flex shrink-0 items-center gap-1 py-3 pr-2 pl-1">
				<button
					aria-label={entry.read ? "Mark as unread" : "Mark as read"}
					className={cn(
						"relative flex size-8 items-center justify-center rounded-full text-muted-foreground outline-none transition-[opacity,background-color,color] after:absolute pointer-coarse:after:-inset-1.5",
						"hover:bg-background hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring",
						// Waits for the pointer only where there is one: a finger has no hover.
						"md:pointer-fine:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
					)}
					onClick={onToggleRead}
					title={entry.read ? "Mark as unread" : "Mark as read"}
					type="button"
				>
					{entry.read ? (
						<span className="size-2.5 rounded-full ring-2 ring-current" />
					) : (
						<CheckIcon className="size-4" />
					)}
				</button>
				{entry.read ? (
					<span aria-hidden="true" className="size-2" />
				) : (
					<span aria-hidden="true" className="size-2 rounded-full bg-brand" />
				)}
			</div>
		</div>
	);
}

/** Marks the search words in a line; with no search, amounts as icons. */
function Highlight({ text, query }: { text: string; query?: string }) {
	const q = query?.trim();
	if (!q) {
		return <CurrencyText>{text}</CurrencyText>;
	}
	const lower = text.toLowerCase();
	const needle = q.toLowerCase();
	const parts: ReactNode[] = [];
	let from = 0;
	let at = lower.indexOf(needle);
	while (at !== -1) {
		parts.push(text.slice(from, at));
		parts.push(
			<mark className="rounded-sm bg-brand/30 px-0.5 text-foreground" key={at}>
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
		<div className="flex flex-col items-center gap-3 rounded-2xl bg-muted/40 px-6 py-14 text-center">
			<span
				aria-hidden="true"
				className={cn(TILE, "size-14 rounded-2xl")}
				style={tileStyle(222)}
			>
				<Icon className="size-7" />
			</span>
			<div className="space-y-1">
				<p className="font-bold font-display text-lg">{title}</p>
				{description ? (
					<p className="max-w-sm text-muted-foreground text-sm">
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
