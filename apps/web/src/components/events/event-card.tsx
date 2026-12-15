"use client";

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

import { EventBanner, LiveBadge } from "./event-banner";
import { HostAvatar } from "./host-avatar";
import type { EventItem, RsvpResponse } from "./types";
import { countdown, formatEventRange, steamConnectUrl } from "./utils";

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

export function EventActions({ event }: { event: EventItem }) {
	if (event.serverIp) {
		return (
			<a
				className={buttonVariants({ size: "sm", variant: "secondary" })}
				href={steamConnectUrl(event.serverIp)}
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
				<Badge key={tag} variant="outline">
					{tag}
				</Badge>
			))}
		</div>
	);
}

/** Event card used by Live Now, Starting next and Upcoming lists. */
export function EventCard({
	event,
	className,
}: {
	event: EventItem;
	className?: string;
}) {
	return (
		<article
			className={cn(
				"group flex flex-col overflow-hidden rounded-lg border bg-card",
				className
			)}
		>
			<Link href={`/events/${event.id}`} prefetch={false}>
				<EventBanner className="h-32" event={event}>
					<div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
					<div className="absolute top-2 left-2 flex gap-1">
						{event.live ? <LiveBadge /> : null}
						{event.recurring ? (
							<Badge className="bg-black/60 text-white" variant="secondary">
								<RepeatIcon /> Recurring
							</Badge>
						) : null}
					</div>
					<p className="absolute right-2 bottom-2 left-2 truncate text-white/90 text-xs">
						{formatEventRange(event)}
					</p>
				</EventBanner>
			</Link>
			<div className="flex flex-1 flex-col gap-2 p-3">
				<div className="flex items-center justify-between gap-2 text-muted-foreground text-xs">
					<span className="flex min-w-0 items-center gap-1.5">
						<HostAvatar profile={event.host} />
						{event.host ? (
							<span className="truncate">by {event.host.name}</span>
						) : null}
					</span>
					<span className="shrink-0" suppressHydrationWarning>
						{countdown(event)}
					</span>
				</div>
				<Link
					className="flex items-center gap-1.5 font-medium leading-tight hover:underline"
					href={`/events/${event.id}`}
					prefetch={false}
				>
					<span className="line-clamp-2">{event.title}</span>
					{event.canRegister ? <RsvpIcon response={event.myRsvp} /> : null}
				</Link>
				{event.canRegister ? (
					<p className="flex items-center gap-3 text-muted-foreground text-xs">
						<span className="inline-flex items-center gap-1">
							<UsersIcon className="size-3" /> {event.counts.yes} going
						</span>
						<span className="inline-flex items-center gap-1">
							<StarIcon className="size-3" /> {event.counts.maybe} interested
						</span>
					</p>
				) : null}
				{event.excerpt ? (
					<p className="line-clamp-3 text-muted-foreground text-sm">
						{event.excerpt}
					</p>
				) : null}
				<div className="mt-auto flex items-end justify-between gap-2 pt-1">
					<TagList tags={event.tags} />
					<EventActions event={event} />
				</div>
			</div>
		</article>
	);
}

export function EventGrid({ events }: { events: EventItem[] }) {
	return (
		<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{events.map((e) => (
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
					className="h-64 animate-pulse rounded-lg border bg-muted/40"
					// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton list
					key={i}
				/>
			))}
		</div>
	);
}
