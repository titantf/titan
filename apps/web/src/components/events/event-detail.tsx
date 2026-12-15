"use client";

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	CalendarIcon,
	EyeIcon,
	GiftIcon,
	RepeatIcon,
	ServerIcon,
	ShieldAlertIcon,
	SwordsIcon,
} from "lucide-react";
import Link from "next/link";
import { BackLink } from "@/components/site/back-link";
import { Prose } from "@/components/site/prose";
import { SIDE_TITLE } from "@/components/site/section-title";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { Comments } from "./comments";
import { EventBanner, LiveBadge } from "./event-banner";
import { EventActions, TagList } from "./event-card";
import { HostAvatar } from "./host-avatar";
import { ModerationToolbar } from "./moderation-toolbar";
import { RsvpButtons } from "./rsvp-buttons";
import type { EventDetail } from "./types";
import { countdown, formatDate, formatEventRange } from "./utils";
import { ViewTracker } from "./view-tracker";

function Stat({ label, value }: { label: string; value: number }) {
	return (
		<div className="flex flex-col">
			<span className="font-semibold tabular-nums">{value}</span>
			<span className="text-muted-foreground text-xs">{label}</span>
		</div>
	);
}

function SideCard({
	title,
	icon,
	children,
}: {
	title: string;
	icon: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<section className="space-y-3 rounded-2xl bg-card p-4">
			<h2 className={`flex items-center gap-2 ${SIDE_TITLE}`}>
				{icon}
				{title}
			</h2>
			<div>{children}</div>
		</section>
	);
}

function ServerStatusLine({
	server,
	ip,
}: {
	server: NonNullable<EventDetail["server"]>;
	ip: string;
}) {
	const players = `${server.players}${server.connecting > 0 ? ` (+${server.connecting})` : ""}/${server.slots} players${server.map ? ` · ${server.map}` : ""}`;
	return (
		<p className="flex items-center gap-2 text-sm">
			<ServerIcon className="size-4 text-muted-foreground" />
			<span
				className={cn(
					"size-2 rounded-full",
					server.online ? "bg-green-500" : "bg-muted-foreground"
				)}
			/>
			{server.online ? (
				<span>{players}</span>
			) : (
				<span className="text-muted-foreground">Offline</span>
			)}
			<span className="text-muted-foreground text-xs tabular-nums">{ip}</span>
		</p>
	);
}

function StatsRow({ event }: { event: EventDetail["event"] }) {
	return (
		<div className="flex flex-wrap gap-6 rounded-xl bg-tint px-4 py-3">
			<div className="flex items-center gap-1.5">
				<EyeIcon className="size-4 text-muted-foreground" />
				<Stat label="Views" value={event.views} />
			</div>
			{event.canRegister ? (
				<>
					<Stat label="Going" value={event.counts.yes} />
					<Stat label="Interested" value={event.counts.maybe} />
					<Stat label="Can't go" value={event.counts.no} />
				</>
			) : null}
		</div>
	);
}

function RsvpSection({
	event,
	signedIn,
}: {
	event: EventDetail["event"];
	signedIn: boolean;
}) {
	if (!event.canRegister || event.pending || event.deleted) {
		return null;
	}
	if (!signedIn) {
		return (
			<p className="text-muted-foreground text-sm">
				Sign in to register for this event.
			</p>
		);
	}
	return <RsvpButtons eventId={event.id} initial={event.myRsvp} />;
}

export function EventDetailView({ detail }: { detail: EventDetail }) {
	const { data: me } = useMe();
	const { event, boosts, series, server } = detail;
	// The challenge card links to /challenges: hidden while that flag is off.
	const { challenges: challengesOn } = useFlags();
	const challenge = challengesOn ? detail.challenge : null;
	return (
		<div className="space-y-5">
			<ViewTracker eventId={event.id} />
			<div>
				<BackLink className="mb-3" href="/events">
					Events
				</BackLink>
				<div className="flex flex-wrap items-end justify-between gap-3">
					<div className="flex min-w-0 flex-wrap items-center gap-2">
						<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
							{event.title}
						</h1>
						{event.live ? <LiveBadge /> : null}
					</div>
					<ModerationToolbar detail={detail} />
				</div>
			</div>

			{event.deleted ? (
				<Alert variant="destructive">
					<ShieldAlertIcon />
					<AlertTitle>This event has been deleted or rejected</AlertTitle>
					{event.remarks ? (
						<AlertDescription>Reason: {event.remarks}</AlertDescription>
					) : null}
				</Alert>
			) : null}
			{event.pending && !event.deleted ? (
				<Alert>
					<ShieldAlertIcon />
					<AlertTitle>Under review</AlertTitle>
					<AlertDescription>
						This event is waiting for review by the moderation team and is not
						visible in the public calendar yet.
					</AlertDescription>
				</Alert>
			) : null}

			<div className="grid gap-5 lg:grid-cols-[1fr_280px]">
				<div className="min-w-0 space-y-5">
					<article className="overflow-hidden rounded-2xl bg-card">
						<EventBanner className="h-56" event={event} priority>
							<div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
							<div className="absolute right-3 bottom-3 left-3 flex flex-wrap items-end justify-between gap-2 text-white">
								<div className="space-y-0.5">
									<p className="flex items-center gap-1.5 text-sm">
										<CalendarIcon className="size-4" />{" "}
										{formatEventRange(event)}
									</p>
									<p className="text-white/80 text-xs" suppressHydrationWarning>
										{countdown(event)}
									</p>
								</div>
								<EventActions event={event} />
							</div>
						</EventBanner>
						<div className="space-y-5 p-4 md:p-5">
							{server ? (
								<ServerStatusLine ip={event.serverIp} server={server} />
							) : null}
							<StatsRow event={event} />
							<RsvpSection event={event} signedIn={!!me} />
							<div>
								<h2 className={`mb-2 ${SIDE_TITLE}`}>Details</h2>
								{event.description.trim() ? (
									<Prose html={event.descriptionHtml} />
								) : (
									<p className="text-muted-foreground text-sm">
										The host has not added details.
									</p>
								)}
							</div>
							<div className="flex flex-wrap items-center justify-between gap-3">
								<div className="flex items-center gap-2 text-sm">
									<span className="text-muted-foreground">Hosted by</span>
									<HostAvatar profile={event.host} showName />
								</div>
								<TagList tags={event.tags} />
							</div>
						</div>
					</article>
					<Comments eventId={event.id} />
				</div>

				<aside className="space-y-3">
					{challenge ? (
						<SideCard
							icon={<SwordsIcon className="size-4" />}
							title="Challenges"
						>
							<p className="mb-2 text-sm">{challenge.name}</p>
							<a
								className={buttonVariants({ className: "w-full", size: "sm" })}
								href={
									challenge.code
										? `/challenges?code=${encodeURIComponent(challenge.code)}`
										: "/challenges"
								}
							>
								Accept challenge
							</a>
						</SideCard>
					) : null}
					{boosts.length > 0 ? (
						<SideCard icon={<GiftIcon className="size-4" />} title="Bonuses">
							<ul className="space-y-2">
								{boosts.map((b) => (
									<li className="flex items-center gap-2 text-sm" key={b.id}>
										<span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-foreground text-background">
											<GiftIcon className="size-3.5" />
										</span>
										{b.text}
									</li>
								))}
							</ul>
						</SideCard>
					) : null}
					{series.length > 0 ? (
						<SideCard
							icon={<RepeatIcon className="size-4" />}
							title="Recurring on"
						>
							<ul className="max-h-80 space-y-1 overflow-y-auto">
								{series.map((s) => (
									<li key={s.id}>
										<Link
											className={cn(
												"block rounded-md px-2 py-1 text-sm hover:bg-muted",
												s.deleted && "text-muted-foreground line-through"
											)}
											href={`/events/${s.id}`}
										>
											{s.allDay
												? formatDate(s.startAt)
												: formatEventRange({ ...s, allDay: false })}
										</Link>
									</li>
								))}
							</ul>
						</SideCard>
					) : null}
				</aside>
			</div>
		</div>
	);
}
