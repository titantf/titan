"use client";

import { isAgentTagsTag } from "@hype/contracts/agent-tags";
import { eventEffectOf } from "@hype/contracts/event-effects";
import { opensNewTab } from "@hype/contracts/own-site";
import { Badge } from "@hype/ui/components/badge";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowRightIcon,
	CheckIcon,
	ExternalLinkIcon,
	PlayIcon,
	RepeatIcon,
	StarIcon,
	UsersIcon,
	XIcon,
} from "lucide-react";
import Link from "next/link";
import { ZoneText } from "@/components/core/zone-text";
import { GuildOnlyMark } from "@/components/guilds/guild-only-mark";
import { SnowCap } from "@/components/seasonal/snow-cap";
import { announceJoin } from "@/components/servers/announce-join";
import { NewHere, useNewIds } from "@/components/site/section-visit";
import { PlayerLink } from "@/components/social/profile-hover";
import { newFirst } from "@/hooks/use-news";
import { useNow } from "@/hooks/use-now";
import { DateTile } from "./date-tile";
import { LiveBadge } from "./event-banner";
import { EventCover } from "./event-cover";
import { HostAvatar, HostName } from "./host-avatar";
import { RegisterButton } from "./register-button";
import type { EventItem, RsvpResponse } from "./types";
import { countdown, endTime, steamConnectUrl, whenLines } from "./utils";

const RSVP_ICON: Record<RsvpResponse, typeof CheckIcon> = {
	maybe: StarIcon,
	no: XIcon,
	yes: CheckIcon,
};

export function RsvpIcon({ response }: { response: RsvpResponse | null }) {
	if (!response) {
		return null;
	}
	const Icon = RSVP_ICON[response];
	const label = { maybe: "Interested", no: "Can't attend", yes: "Going" }[
		response
	];
	return (
		<Icon
			aria-label={label}
			className="size-3.5 shrink-0 text-muted-foreground"
		/>
	);
}

/** Joins the event's server until the event is over, or opens its link. */
export function EventActions({ event }: { event: EventItem }) {
	if (event.serverIp) {
		return endTime(event) < Date.now() ? null : (
			<a
				className={buttonVariants({ size: "sm", variant: "secondary" })}
				href={steamConnectUrl(event.serverIp)}
				onClick={announceJoin}
			>
				<PlayIcon /> Connect
			</a>
		);
	}
	if (event.link) {
		return (
			<a
				className={buttonVariants({ size: "sm", variant: "secondary" })}
				href={event.link}
				{...(opensNewTab(event.link)
					? { rel: "noopener noreferrer nofollow", target: "_blank" }
					: {})}
			>
				{opensNewTab(event.link) ? <ExternalLinkIcon /> : <ArrowRightIcon />}{" "}
				Open link
			</a>
		);
	}
	return null;
}

export function TagList({ tags }: { tags: string[] }) {
	if (tags.length === 0) {
		return null;
	}
	return (
		<div className="flex flex-wrap gap-1">
			{tags.map((tag) => (
				<Badge key={tag} variant="secondary">
					{tag}
				</Badge>
			))}
		</div>
	);
}

const MY_RSVP: Partial<
	Record<RsvpResponse, { className: string; label: string }>
> = {
	maybe: {
		className: "bg-amber-500/15 text-amber-800 dark:text-amber-400",
		label: "Interested",
	},
	yes: {
		className: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-400",
		label: "Going",
	},
};

/** The card's time line: the hours, or the days of a multi-day event. */
function timeLine(event: EventItem) {
	const { day, hours } = whenLines(event);
	return hours === "All day" && day.includes(" to ") ? day : hours;
}

/** "Starts in 2 hours", right on a page left open too. */
function EventCountdown({ event }: { event: EventItem }) {
	const now = useNow(30_000);
	return (
		<span
			className={cn(event.live && "text-destructive")}
			suppressHydrationWarning
		>
			{countdown(event, now)}
		</span>
	);
}

/**
 * Event card used by Live now, Starting next, Upcoming and Past: the cover
 * with a calendar date, then the time, title, host and who is coming.
 */
export function EventCard({
	event,
	className,
}: {
	event: EventItem;
	className?: string;
}) {
	const href = `/events/${event.id}` as const;
	const mine = event.canRegister && event.myRsvp ? MY_RSVP[event.myRsvp] : null;
	// What it switches on in game is on the event's page, in words.
	const type = event.tags.find(
		(tag) => !(eventEffectOf(tag) || isAgentTagsTag(tag))
	);
	return (
		<article
			className={cn(
				"group relative flex flex-col overflow-hidden rounded-2xl bg-card transition-colors hover:bg-tint",
				className
			)}
		>
			<SnowCap />
			<Link href={href} prefetch={false} tabIndex={-1}>
				<EventCover className="aspect-[2/1] w-full" event={event}>
					<DateTile
						allDay={event.allDay}
						at={event.startAt}
						className="absolute top-3 left-3 bg-background text-foreground shadow-sm"
					/>
					<div className="absolute top-3 right-3 flex gap-1 max-[19rem]:left-18 max-[19rem]:flex-wrap max-[19rem]:justify-end">
						<NewHere id={event.parentId ?? event.id} />
						{event.live ? <LiveBadge /> : null}
						{event.recurring ? (
							<span className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 font-semibold text-[10px] text-white uppercase tracking-wider">
								<RepeatIcon className="size-3" /> Recurring
							</span>
						) : null}
					</div>
				</EventCover>
			</Link>
			<div className="flex flex-1 flex-col gap-2 p-4">
				<p className="flex flex-wrap items-center gap-x-2 font-medium text-muted-foreground text-xs">
					<ZoneText>{() => timeLine(event)}</ZoneText>
					<EventCountdown event={event} />
					{event.guild ? <GuildOnlyMark /> : null}
				</p>
				<Link
					className="font-semibold text-base leading-snug hover:underline pointer-coarse:-my-[1px] pointer-coarse:py-[1px]"
					href={href}
					prefetch={false}
				>
					<span className="line-clamp-2">{event.title}</span>
				</Link>
				<div className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
					<HostAvatar profile={event.host} />
					{event.host ? (
						<PlayerLink
							className="inline-flex min-w-0 items-center gap-1.5 hover:underline"
							steamId={event.host.steamId}
						>
							<HostName className="text-xs" profile={event.host} />
						</PlayerLink>
					) : null}
				</div>
				<div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
					<div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
						{mine ? (
							<span
								className={cn(
									"inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold",
									mine.className
								)}
							>
								{event.myRsvp === "yes" ? (
									<CheckIcon className="size-3" />
								) : (
									<StarIcon className="size-3" />
								)}
								{mine.label}
							</span>
						) : null}
						{event.canRegister && event.counts.yes > 0 ? (
							<span className="inline-flex items-center gap-1">
								<UsersIcon className="size-3" /> {event.counts.yes} going
							</span>
						) : null}
						{type ? (
							<span className="rounded-full bg-muted px-2 py-0.5">{type}</span>
						) : null}
					</div>
					<div className="flex flex-wrap gap-2">
						<RegisterButton event={event} />
						<EventActions event={event} />
					</div>
				</div>
			</div>
		</article>
	);
}

export function EventGrid({ events }: { events: EventItem[] }) {
	const newIds = useNewIds();
	return (
		<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{newFirst(events, (e) => newIds.has(e.parentId ?? e.id)).map((e) => (
				<EventCard event={e} key={e.id} />
			))}
		</div>
	);
}

export function EventGridSkeleton({ count = 3 }: { count?: number }) {
	return (
		<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{Array.from({ length: count }, (_, i) => (
				<div
					className="h-72 animate-pulse rounded-2xl bg-muted/60"
					// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton list
					key={i}
				/>
			))}
		</div>
	);
}
