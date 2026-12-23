"use client";

/**
 * The list inside the notifications popover (rail row and phone top bar):
 * the latest unread notifications first, a switch to all recent ones, mark
 * all read, and a link to the full page. Opening a notification marks it
 * read; just opening the popover does not. Rows from a player show their
 * face and linked name, with the type's coloured badge (the same colours
 * as the notifications page); likes on one thing fold into "Ana and 2 others".
 * The column is header, list, footer: only the list scrolls, so the footer
 * never covers a row.
 */
import { Button } from "@hype/ui/components/button";
import { DialogTitle } from "@hype/ui/components/dialog";
import { PopoverTitle } from "@hype/ui/components/popover";
import { ScrollArea } from "@hype/ui/components/scroll-area";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightIcon, CheckCheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { NotificationTypeIcon } from "@/components/birthday/gifts/notice-icon";
import { PartyInviteAnswer } from "@/components/chat/party-invite-answer";
import {
	ActorFace,
	NotificationBody,
} from "@/components/core/notification-actor";
import {
	categoryOf,
	TILE,
	tileStyle,
} from "@/components/core/notification-categories";
import {
	groupNotifications,
	type NotificationEntry,
} from "@/components/core/notification-groups";
import { notificationText } from "@/components/core/notification-text";
import { GuildInviteAnswer } from "@/components/guilds/invite-answer";
import { SkeletonOf } from "@/components/site/skullet";
import { useOpenHref } from "@/hooks/use-feature-switches";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { NOTIFICATIONS_KEY } from "@/lib/live/query-keys";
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
		"Your post got a new like."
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

/** The sample rows as the panel draws them: one entry each. */
const SAMPLE_ENTRIES = groupNotifications(SAMPLE_NOTIFICATIONS);

const errorText = (error: unknown) =>
	error instanceof ApiError ? error.message : "Something went wrong.";

export function NotificationsPanel({
	inDialog = false,
	unread,
	onNavigate,
}: {
	/** In the phone bell's drawer (a dialog), not a popover. */
	inDialog?: boolean;
	unread: number;
	/** Called when a link in the panel is followed, to close the popover. */
	onNavigate: () => void;
}) {
	const Title = inDialog ? DialogTitle : PopoverTitle;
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
		queryKey: [...NOTIFICATIONS_KEY, "popover", view],
	});

	const refresh = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
			invalidateMe(),
		]);
	const markAll = useMutation({
		mutationFn: () => api.post("/api/core/notifications/read", { all: true }),
		onError: (error) => toast.error(errorText(error)),
		onSuccess: refresh,
	});
	const markRead = useMutation({
		mutationFn: (ids: string[]) =>
			api.post("/api/core/notifications/read", { ids }),
		onSuccess: refresh,
	});

	const items = list.data?.items ?? [];
	const entries = groupNotifications(items);
	const open = (entry: NotificationEntry) => {
		if (!entry.read) {
			markRead.mutate(entry.ids);
		}
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex shrink-0 items-center justify-between gap-2 px-3.5 pt-3 pb-2">
				<Title className="font-bold font-display text-base">
					Notifications
				</Title>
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

			<fieldset className="mx-3.5 mb-2 grid shrink-0 grid-cols-2 gap-1 rounded-full border-0 bg-muted p-0.5">
				<legend className="sr-only">Show</legend>
				<ViewButton
					active={view === "unread"}
					onClick={() => setView("unread")}
				>
					Unread
					{unread > 0 ? (
						<span className="rounded-full bg-brand px-1.5 font-bold text-[10px] text-brand-foreground tabular-nums leading-4">
							{unread > 99 ? "99+" : String(unread)}
						</span>
					) : null}
				</ViewButton>
				<ViewButton active={view === "all"} onClick={() => setView("all")}>
					All
				</ViewButton>
			</fieldset>

			{/* Only the list scrolls. It takes the height left between the
			    header and the footer (never more than the cap), so its last row
			    can always scroll fully into view. */}
			<ScrollArea className="flex min-h-0 flex-1 flex-col overflow-hidden [&>[data-slot=scroll-area-viewport]]:h-auto [&>[data-slot=scroll-area-viewport]]:max-h-[min(26rem,55vh)] [&>[data-slot=scroll-area-viewport]]:min-h-0 [&>[data-slot=scroll-area-viewport]]:flex-1">
				{list.isError ? (
					<div className="space-y-2 p-6 text-center text-muted-foreground text-sm">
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
							className="flex size-10 items-center justify-center rounded-full bg-muted"
						>
							<CheckCheckIcon className="size-5 text-muted-foreground" />
						</span>
						<p className="font-medium text-sm">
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

				{list.isPending || entries.length > 0 ? (
					<SkeletonOf
						data={list.isPending ? null : entries}
						label="Loading notifications"
						sample={SAMPLE_ENTRIES}
					>
						{(rows) => (
							<ul className="space-y-0.5 p-1.5">
								{rows.map((entry) => (
									<li key={entry.item.id}>
										<NotificationRow
											entry={entry}
											onNavigate={onNavigate}
											onOpen={() => open(entry)}
										/>
									</li>
								))}
							</ul>
						)}
					</SkeletonOf>
				) : null}
			</ScrollArea>

			<Link
				className="flex shrink-0 items-center justify-center gap-1.5 px-3 py-2.5 font-medium text-sm transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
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
				"flex h-7 items-center justify-center gap-1.5 rounded-full font-medium text-xs transition-colors",
				"outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
	entry,
	onOpen,
	onNavigate,
}: {
	entry: NotificationEntry;
	onOpen: () => void;
	onNavigate: () => void;
}) {
	const n = entry.item;
	const meta = categoryOf(n.category);
	const Icon = meta.icon;
	const href = useOpenHref(n.href);
	const sentence = notificationText(entry);
	const lead =
		n.actor && entry.actors.length < 2 ? (
			<ActorFace
				actor={n.actor}
				badgeClassName="bg-[oklch(0.6_0.16_var(--tile-h))] text-white ring-popover"
				badgeStyle={tileStyle(meta.hue)}
				className="size-9"
				icon={Icon}
				named={sentence.lead.kind === "players"}
				onFollow={onNavigate}
			/>
		) : (
			<span
				aria-hidden="true"
				className={cn(TILE, "mt-0.5 size-9 rounded-xl")}
				style={tileStyle(meta.hue)}
			>
				<NotificationTypeIcon
					className="size-[18px]"
					fallback={Icon}
					type={n.type}
				/>
			</span>
		);
	// The row's link lies under the content, so the player links inside it
	// stay links of their own (no link in a link).
	const label = `${entry.read ? "" : "Unread: "}${n.title || n.type}. ${n.message}`;
	const hit = "absolute inset-0 rounded-xl outline-none";
	return (
		<div
			className={cn(
				"relative flex w-full gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors",
				entry.read
					? "hover:bg-muted/60 has-[>[data-row-hit]:focus-visible]:bg-muted"
					: "bg-brand/[0.07] hover:bg-brand/[0.12] has-[>[data-row-hit]:focus-visible]:bg-brand/[0.12]"
			)}
		>
			{href ? (
				<Link
					aria-label={label}
					className={hit}
					data-row-hit=""
					href={href as Route}
					onClick={() => {
						onOpen();
						onNavigate();
					}}
					prefetch={false}
				/>
			) : (
				<button
					aria-label={label}
					className={hit}
					data-row-hit=""
					onClick={onOpen}
					type="button"
				/>
			)}
			<div className="pointer-events-none flex min-w-0 flex-1 gap-3">
				{lead}
				<div className="min-w-0 flex-1">
					<NotificationBody
						entry={entry}
						onFollow={onNavigate}
						ringClassName="ring-popover"
						sentence={sentence}
						size="popover"
					/>
					<GuildInviteAnswer notice={n} onAnswered={onOpen} />
					<PartyInviteAnswer notice={n} onAnswered={onOpen} />
				</div>
				{entry.read ? null : (
					<span
						aria-hidden="true"
						className="mt-1.5 size-2 shrink-0 rounded-full bg-brand"
					/>
				)}
			</div>
		</div>
	);
}
