import { linkTargetProps, ownSitePath } from "@hype/contracts/own-site";
import {
	groupSeasonalEvents,
	type SeasonalEvent,
} from "@hype/contracts/seasonal-events";
import type { SantaEventView } from "@hype/contracts/secret-santa";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { cn } from "@hype/ui/lib/utils";
import { GiftIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { RedPacketArt } from "@/components/lunar-new-year/red-packet-art";

import { EventBanner } from "./event-banner";
import { SantaOpens } from "./santa-opens";
import { SeasonCountdown } from "./season-countdown";
import { seasonalDates } from "./seasonal-dates";

/**
 * The picture of an event. Lunar New Year without a picture of its own is the
 * red packet; every other event without one is a plain gradient.
 */
export function SeasonalArt({
	children,
	className,
	event,
	priority,
	px,
}: {
	children?: ReactNode;
	className?: string;
	event: Pick<SeasonalEvent, "banner" | "id" | "kind">;
	priority?: boolean;
	/** How wide it is drawn (EventBanner). */
	px?: number;
}) {
	if (event.kind === "lunar-new-year" && !event.banner) {
		return (
			<div className={cn("relative overflow-hidden bg-[#6e0a1a]", className)}>
				<RedPacketArt className="absolute inset-0 m-auto h-3/4 w-auto rotate-6" />
				{children}
			</div>
		);
	}
	return (
		<EventBanner
			className={className}
			event={event}
			priority={priority}
			px={px}
		>
			{children}
		</EventBanner>
	);
}

function Rewards({ rewards }: { rewards: string[] }) {
	if (rewards.length === 0) {
		return null;
	}
	return (
		<div className="space-y-2">
			<h4 className="font-semibold text-sm">Rewards</h4>
			<ul className="space-y-2">
				{rewards.map((reward) => (
					<li className="flex gap-2 text-sm" key={reward}>
						<GiftIcon
							aria-hidden="true"
							className="mt-0.5 size-4 shrink-0 text-muted-foreground"
						/>
						<span className="min-w-0 text-pretty">{reward}</span>
					</li>
				))}
			</ul>
		</div>
	);
}

const LINK_CLASS = cn(
	buttonVariants({ size: "lg", variant: "outline" }),
	"h-10 px-4"
);

function Links({ links }: { links: SeasonalEvent["links"] }) {
	if (links.length === 0) {
		return null;
	}
	return (
		<ul className="flex flex-wrap gap-2">
			{links.map(({ href, label }) => {
				const path = ownSitePath(href);
				return (
					<li key={`${label} ${href}`}>
						{path ? (
							<Link className={LINK_CLASS} href={path as Route}>
								{label}
							</Link>
						) : (
							<a className={LINK_CLASS} href={href} {...linkTargetProps(href)}>
								{label}
							</a>
						)}
					</li>
				);
			})}
		</ul>
	);
}

/** An event on right now: its picture wide, with the name on it. */
function CurrentEvent({
	event,
	now,
	priority,
	santa,
}: {
	event: SeasonalEvent;
	now: number;
	priority: boolean;
	santa?: SantaEventView | null;
}) {
	const withSanta = event.links.some(
		({ href }) => ownSitePath(href) === "/secret-santa"
	);
	return (
		<article className="overflow-hidden rounded-3xl bg-card">
			<SeasonalArt
				className="flex min-h-72 items-end bg-[position:50%_25%] sm:min-h-104"
				event={event}
				priority={priority}
				px={960}
			>
				<div
					aria-hidden="true"
					className="absolute inset-0 bg-linear-to-t from-black/85 via-black/30 to-transparent"
				/>
				<div className="relative space-y-2 p-5 text-white sm:p-8">
					<h3 className="text-balance font-display font-extrabold text-4xl uppercase leading-none sm:text-6xl">
						{event.title}
					</h3>
					<p className="font-medium text-sm sm:text-base">
						{seasonalDates(event)}
						<span className="block text-white/80 sm:ml-3 sm:inline">
							<SeasonCountdown
								endsAt={event.endsAt}
								now={now}
								startsAt={event.startsAt}
								status={event.status}
							/>
						</span>
					</p>
				</div>
			</SeasonalArt>
			<div className="grid gap-6 p-5 sm:p-8 md:grid-cols-2 md:gap-10">
				<div className="space-y-5">
					<p className="text-pretty">{event.summary}</p>
					<Links links={event.links} />
					{santa && withSanta ? <SantaOpens event={santa} /> : null}
				</div>
				<Rewards rewards={event.rewards} />
			</div>
		</article>
	);
}

/** An upcoming or past event. `brief` leaves its rewards out. */
function EventCard({
	brief,
	event,
	now,
}: {
	brief?: boolean;
	event: SeasonalEvent;
	now: number;
}) {
	return (
		<article className="flex h-full flex-col overflow-hidden rounded-2xl bg-card">
			<SeasonalArt className="aspect-video" event={event} />
			<div className="flex flex-1 flex-col gap-4 p-5">
				<div className="space-y-1.5">
					<h3 className="text-balance font-display font-extrabold text-2xl uppercase leading-none">
						{event.title}
					</h3>
					<p className="text-muted-foreground text-sm">
						{seasonalDates(event)}
						<span className="block">
							<SeasonCountdown
								endsAt={event.endsAt}
								now={now}
								startsAt={event.startsAt}
								status={event.status}
							/>
						</span>
					</p>
				</div>
				<p className="text-pretty text-sm">{event.summary}</p>
				{brief ? null : <Rewards rewards={event.rewards} />}
				{event.links.length > 0 ? (
					<div className="mt-auto pt-1">
						<Links links={event.links} />
					</div>
				) : null}
			</div>
		</article>
	);
}

function EventSection({
	children,
	title,
}: {
	children: ReactNode;
	title: string;
}) {
	return (
		<section className="space-y-4">
			<h2 className="font-display font-extrabold text-2xl uppercase leading-none">
				{title}
			</h2>
			{children}
		</section>
	);
}

function CardGrid({
	brief,
	events,
	now,
}: {
	brief?: boolean;
	events: SeasonalEvent[];
	now: number;
}) {
	return (
		<ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{events.map((event) => (
				<li key={event.id}>
					<EventCard brief={brief} event={event} now={now} />
				</li>
			))}
		</ul>
	);
}

/**
 * What is on now, at the top of /events (#1892) and of /events/seasonal.
 * Nothing at all when no season is on. `santa` adds the time the Secret Santa
 * gifts open to an event that links to them.
 */
export function SeasonOnNow({
	events,
	now,
	santa,
}: {
	events: readonly SeasonalEvent[];
	now: number;
	santa?: SantaEventView | null;
}) {
	const { current } = groupSeasonalEvents(events);
	if (current.length === 0) {
		return null;
	}
	return (
		<EventSection title="On now">
			{current.map((event, index) => (
				<CurrentEvent
					event={event}
					key={event.id}
					now={now}
					priority={index === 0}
					santa={santa}
				/>
			))}
		</EventSection>
	);
}

const DAY_MS = 86_400_000;
/** How long before its start an event stands on /events, in UTC days. */
const SOON_DAYS = 7;

/** It starts within a week, in whole UTC days. */
const startsSoon = (event: SeasonalEvent, now: number): boolean =>
	Math.floor(Date.parse(event.startsAt) / DAY_MS) - Math.floor(now / DAY_MS) <=
	SOON_DAYS;

/**
 * The seasonal events that start within a week, on /events under what is on
 * now: a player who never opens /events/seasonal still hears of New Year
 * before it starts. Nothing at all when none is that close.
 */
export function SeasonComingUp({
	events,
	now,
}: {
	events: readonly SeasonalEvent[];
	now: number;
}) {
	const soon = groupSeasonalEvents(events).upcoming.filter((event) =>
		startsSoon(event, now)
	);
	if (soon.length === 0) {
		return null;
	}
	return (
		<EventSection title="Coming up">
			<CardGrid brief events={soon} now={now} />
		</EventSection>
	);
}

/**
 * Titan's big events (titantf/titan#144): what is on now, what comes next and
 * what has been. A section with nothing in it is left out.
 */
export function SeasonalEventsView({
	events,
	now,
	santa,
}: {
	events: readonly SeasonalEvent[];
	now: number;
	santa?: SantaEventView | null;
}) {
	const { past, upcoming } = groupSeasonalEvents(events);
	if (events.length === 0) {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>No seasonal events yet</EmptyTitle>
					<EmptyDescription>
						Halloween, Smissmas and the other big events show up here.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	return (
		<div className="space-y-10">
			<SeasonOnNow events={events} now={now} santa={santa} />
			{upcoming.length > 0 ? (
				<EventSection title="Coming up">
					<CardGrid events={upcoming} now={now} />
				</EventSection>
			) : null}
			{past.length > 0 ? (
				<EventSection title="Past events">
					<CardGrid events={past} now={now} />
				</EventSection>
			) : null}
		</div>
	);
}
