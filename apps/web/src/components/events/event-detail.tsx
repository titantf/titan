"use client";

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { cn } from "@hype/ui/lib/utils";
import { EyeIcon, GiftIcon, RepeatIcon, ShieldAlertIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";

import { ZoneText } from "@/components/core/zone-text";
import { BackLink } from "@/components/site/back-link";
import { Prose } from "@/components/site/prose";
import { SIDE_TITLE } from "@/components/site/section-title";
import { useMe } from "@/hooks/use-me";
import { countLabel } from "@/lib/format";

import type { CalendarEvent } from "./calendar-links";
import { Comments } from "./comments";
import { LiveBadge } from "./event-banner";
import { TagList } from "./event-card";
import { EventContracts } from "./event-contracts";
import { EventCover } from "./event-cover";
import { EventPack } from "./event-pack";
import { EventPeople } from "./event-people";
import { EventRange } from "./event-range";
import { AddToCalendar, ShareEvent } from "./event-share";
import { WhenRow, WhereRow } from "./event-when-where";
import { ModerationToolbar } from "./moderation-toolbar";
import { RsvpButtons } from "./rsvp-buttons";
import type { EventDetail } from "./types";
import { countdown, dateTile } from "./utils";
import { ViewTracker } from "./view-tracker";

type Detail = EventDetail["event"];

const CHIP =
	"inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 font-semibold text-[11px] text-muted-foreground uppercase tracking-wider";

/** The cover: the host's banner, or the server's map or a colour with the date. */
function Cover({ event }: { event: Detail }) {
	return (
		<EventCover
			className="aspect-[16/10] w-full rounded-2xl"
			event={event}
			priority
			scrim
		>
			{event.banner ? null : (
				<div className="absolute inset-x-5 bottom-4 text-white">
					<ZoneText className="block font-semibold text-sm text-white/75 uppercase tracking-widest">
						{() => dateTile(event.startAt).month}
					</ZoneText>
					<ZoneText className="block font-display font-extrabold text-7xl tabular-nums leading-none">
						{() => dateTile(event.startAt).day}
					</ZoneText>
				</div>
			)}
			{event.live ? (
				<LiveBadge className="absolute top-3 left-3 shadow-sm" />
			) : null}
		</EventCover>
	);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="space-y-3">
			<h2 className={SIDE_TITLE}>{title}</h2>
			{children}
		</section>
	);
}

/** The register card: when it starts, the answer buttons, then calendar and share. */
function RegisterCard({
	detail,
	ended,
	signedIn,
}: {
	detail: EventDetail;
	ended: boolean;
	signedIn: boolean;
}) {
	const { event, recap } = detail;
	const open = !(event.pending || event.deleted || ended);
	const [origin, setOrigin] = useState("https://titan.tf");
	useEffect(() => setOrigin(window.location.origin), []);
	const calendar: CalendarEvent = {
		allDay: event.allDay,
		description: event.excerpt,
		endsAt: event.endsAt,
		id: event.id,
		location: event.serverIp || event.link,
		startAt: event.startAt,
		title: event.title,
		url: `${origin}/events/${event.id}`,
	};
	const went = event.counts.yes;
	return (
		<div className="space-y-3 rounded-2xl bg-card p-4">
			<p
				className={cn(
					"font-semibold text-sm",
					event.live
						? "text-red-600 dark:text-red-400"
						: "text-muted-foreground"
				)}
				suppressHydrationWarning
			>
				{countdown(event)}
			</p>
			{open && event.canRegister ? (
				<RsvpButtons
					eventId={event.id}
					initial={event.myRsvp}
					signedIn={signedIn}
				/>
			) : null}
			{open && !event.canRegister ? (
				<p className="text-sm">No sign-up needed. Join when it starts.</p>
			) : null}
			{ended ? (
				<p className="text-sm">
					{event.canRegister && went > 0
						? `${countLabel(went, "player")} went.`
						: "This event is over."}
					{recap
						? ` ${countLabel(recap.finished, "player")} finished the pack.`
						: ""}
				</p>
			) : null}
			<div className="flex flex-wrap gap-2">
				{ended || event.deleted ? null : <AddToCalendar event={calendar} />}
				<ShareEvent title={event.title} url={calendar.url} />
			</div>
		</div>
	);
}

/** Tags, bonuses and the other dates of a recurring event. */
function Extras({ detail }: { detail: EventDetail }) {
	const { event, boosts, series } = detail;
	return (
		<div className="space-y-5">
			{event.tags.length > 0 ? (
				<Section title="Tags">
					<TagList tags={event.tags} />
				</Section>
			) : null}
			{boosts.length > 0 ? (
				<Section title="Bonuses">
					<ul className="space-y-2">
						{boosts.map((b) => (
							<li className="flex items-center gap-2.5 text-sm" key={b.id}>
								<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
									<GiftIcon className="size-4" />
								</span>
								{b.text}
							</li>
						))}
					</ul>
				</Section>
			) : null}
			{series.length > 0 ? (
				<Section title="Also on">
					<ul className="max-h-72 space-y-0.5 overflow-y-auto">
						{series.map((s) => (
							<li key={s.id}>
								<Link
									className={cn(
										"flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted",
										s.id === event.id && "bg-muted font-semibold",
										s.deleted && "text-muted-foreground line-through"
									)}
									href={`/events/${s.id}`}
								>
									<RepeatIcon className="size-3.5 shrink-0 text-muted-foreground" />
									<EventRange event={s} />
								</Link>
							</li>
						))}
					</ul>
				</Section>
			) : null}
			<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
				<EyeIcon className="size-3.5" />
				{countLabel(event.views, "view")}
			</p>
		</div>
	);
}

/**
 * One event, laid out like an invite (#1059): the cover and the people on
 * the left, then the title, when and where, one clear Register button,
 * the details, the challenge pack and the discussion.
 */
export function EventDetailView({ detail }: { detail: EventDetail }) {
	const { data: me } = useMe();
	const { event, challenge, contracts = [], recap, server } = detail;
	const ended = new Date(event.endsAt).getTime() < Date.now();
	const people = (
		<EventPeople
			coHosts={detail.coHosts ?? []}
			ended={ended}
			finished={recap?.finished ?? 0}
			finishers={recap?.finishers ?? []}
			going={event.canRegister ? (detail.going ?? []) : null}
			goingCount={event.counts.yes}
			host={event.host}
			interested={event.counts.maybe}
		/>
	);
	return (
		<div className="space-y-5">
			<ViewTracker eventId={event.id} />
			<div className="flex flex-wrap items-center justify-between gap-3">
				<BackLink href="/events">Events</BackLink>
				<ModerationToolbar detail={detail} />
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

			<div className="grid items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-10">
				<aside className="space-y-6 lg:sticky lg:top-20">
					<Cover event={event} />
					<div className="hidden space-y-6 lg:block">
						{people}
						<Extras detail={detail} />
					</div>
				</aside>

				<div className="min-w-0 space-y-8">
					<header className="space-y-4">
						{event.recurring || ended ? (
							<div className="flex flex-wrap gap-1.5">
								{ended ? <span className={CHIP}>Ended</span> : null}
								{event.recurring ? (
									<span className={CHIP}>
										<RepeatIcon className="size-3" />
										Recurring
									</span>
								) : null}
							</div>
						) : null}
						<h1 className="text-balance font-display font-extrabold text-[clamp(2rem,8.6vw,3.25rem)] uppercase leading-[0.92]">
							{event.title}
						</h1>
						<div className="space-y-3">
							<WhenRow event={event} />
							<WhereRow event={event} server={server} />
						</div>
					</header>

					<RegisterCard detail={detail} ended={ended} signedIn={!!me} />

					<div className="lg:hidden">{people}</div>

					<Section title="About">
						{event.description.trim() ? (
							<Prose html={event.descriptionHtml} />
						) : (
							<p className="text-muted-foreground text-sm">
								The host has not added details.
							</p>
						)}
					</Section>

					{challenge ? <EventPack pack={challenge} times={event} /> : null}

					{contracts.length > 0 ? (
						<EventContracts contracts={contracts} />
					) : null}

					<div className="lg:hidden">
						<Extras detail={detail} />
					</div>

					<Comments eventId={event.id} />
				</div>
			</div>
		</div>
	);
}
