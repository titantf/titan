"use client";

import { agentTagsLine, isAgentTagsTag } from "@hype/contracts/agent-tags";
import {
	type EventEffectKind,
	eventEffectOf,
	eventEffects,
} from "@hype/contracts/event-effects";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	BombIcon,
	EyeIcon,
	GiftIcon,
	PackageIcon,
	RepeatIcon,
	ShieldAlertIcon,
	SkullIcon,
	TagIcon,
	ZapIcon,
} from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";

import { ZoneText } from "@/components/core/zone-text";
import { GuildOnlyMark } from "@/components/guilds/guild-only-mark";
import { BackLink } from "@/components/site/back-link";
import { Prose } from "@/components/site/prose";
import { SIDE_TITLE } from "@/components/site/section-title";
import { PageThread } from "@/components/social/page-thread";
import { useMe } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import { countLabel } from "@/lib/format";

import type { CalendarEvent } from "./calendar-links";
import { LiveBadge } from "./event-banner";
import { TagList } from "./event-card";
import { EventContracts } from "./event-contracts";
import { EventCover } from "./event-cover";
import { EventFeedback } from "./event-feedback";
import { EventPack } from "./event-pack";
import { EventPeople } from "./event-people";
import { EventRange } from "./event-range";
import { AddToCalendar, ShareEvent } from "./event-share";
import { WhenRow, WhereRow } from "./event-when-where";
import { ModerationToolbar } from "./moderation-toolbar";
import { RsvpButtons } from "./rsvp-buttons";
import type { EventDetail } from "./types";
import {
	countdown,
	dateTile,
	eventAt,
	joinLine,
	onEveryServer,
	shownStart,
	startsSoon,
} from "./utils";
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
			// A column of 340 pixels on a computer, the width of a phone.
			px={640}
			scrim
		>
			{event.banner ? null : (
				<div className="absolute inset-x-5 bottom-4 text-white">
					<ZoneText className="block font-semibold text-sm text-white/75 uppercase tracking-widest">
						{() => dateTile(shownStart(event)).month}
					</ZoneText>
					<ZoneText className="block font-display font-extrabold text-7xl tabular-nums leading-none">
						{() => dateTile(shownStart(event)).day}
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

const EFFECT_ICON: Record<EventEffectKind, typeof GiftIcon> = {
	allCrits: ZapIcon,
	armageddon: BombIcon,
	bossFight: SkullIcon,
	supply: PackageIcon,
};

/** What players get, one line each: the event's effects and its bonuses. */
function PerkList({
	perks,
}: {
	perks: { icon: typeof GiftIcon; id: string; text: string }[];
}) {
	return (
		<ul className="space-y-2">
			{perks.map(({ icon: Icon, id, text }) => (
				<li className="flex items-center gap-2.5 text-sm" key={id}>
					<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
						<Icon className="size-4" />
					</span>
					{text}
				</li>
			))}
		</ul>
	);
}

/** The register card: when it starts, the answer buttons, then calendar and share. */
function RegisterCard({
	detail,
	ended,
	now,
	signedIn,
}: {
	detail: EventDetail;
	ended: boolean;
	now: number;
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
					event.live ? "text-destructive" : "text-muted-foreground"
				)}
				suppressHydrationWarning
			>
				{countdown(event, now)}
			</p>
			{open && event.canRegister ? (
				<RsvpButtons
					counts={event.counts}
					eventId={event.id}
					initial={event.myRsvp}
					live={event.live}
					signedIn={signedIn}
					soon={startsSoon(event, now)}
				/>
			) : null}
			{open && !event.canRegister ? (
				<p className="text-sm" suppressHydrationWarning>
					{joinLine(event, now)}
				</p>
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
				{open && onEveryServer(event) ? (
					<Link className={buttonVariants({ size: "sm" })} href="/servers">
						Join a server
					</Link>
				) : null}
				{ended || event.deleted ? null : <AddToCalendar event={calendar} />}
				<ShareEvent title={event.title} url={calendar.url} />
			</div>
		</div>
	);
}

/** Tags, bonuses and the other dates of a recurring event. */
function Extras({ detail }: { detail: EventDetail }) {
	const { event, boosts, series } = detail;
	// The effects have their own section, with what they do.
	const tags = event.tags.filter(
		(tag) => !(eventEffectOf(tag) || isAgentTagsTag(tag))
	);
	return (
		<div className="space-y-5">
			{tags.length > 0 ? (
				<Section title="Tags">
					<TagList tags={tags} />
				</Section>
			) : null}
			{boosts.length > 0 ? (
				<Section title="Bonuses">
					<PerkList
						perks={boosts.map((b) => ({
							icon: GiftIcon,
							id: b.id,
							text: b.text,
						}))}
					/>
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

/** The rating of an event for everyone that took place: nothing before its end. */
function Rating({
	detail: { event, permissions },
	ended,
	signedIn,
}: {
	detail: EventDetail;
	ended: boolean;
	signedIn: boolean;
}) {
	return ended && !(event.pending || event.deleted || event.guild) ? (
		<EventFeedback
			eventId={event.id}
			expected={
				permissions.isHost ||
				permissions.canModerate ||
				event.myRsvp === "yes" ||
				event.myRsvp === "maybe"
			}
			signedIn={signedIn}
		/>
	) : null;
}

/** What this event brings: its effects, and the numbered name tags. */
function perksOf({ agentTags, event }: EventDetail) {
	const perks = eventEffects(event.tags).map((e) => ({
		icon: EFFECT_ICON[e.kind],
		id: e.tag,
		text: e.label,
	}));
	if (agentTags) {
		perks.push({
			icon: TagIcon,
			id: "agent-tags",
			text: agentTagsLine(agentTags),
		});
	}
	return perks;
}

/** "Guild only", "Ended" and "Recurring", over the title. */
function EventMarks({ ended, event }: { ended: boolean; event: Detail }) {
	if (!(event.recurring || ended || event.guild)) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center gap-1.5">
			{event.guild ? <GuildOnlyMark className="mr-1.5" /> : null}
			{ended ? <span className={CHIP}>Ended</span> : null}
			{event.recurring ? (
				<span className={CHIP}>
					<RepeatIcon className="size-3" />
					Recurring
				</span>
			) : null}
		</div>
	);
}

/**
 * One event, laid out like an invite (#1059): the cover and the people on
 * the left, then the title, when and where, one clear Register button,
 * the details, the challenge pack and the discussion.
 */
export function EventDetailView({ detail: loaded }: { detail: EventDetail }) {
	const { data: me } = useMe();
	// Nothing loads this page again: it follows the clock to the start and the end.
	const now = useNow(10_000);
	const event = eventAt(loaded.event, now);
	const detail = { ...loaded, event };
	const { challenge, contracts = [], recap, server } = detail;
	const ended = new Date(event.endsAt).getTime() < now;
	const perks = perksOf(detail);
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
				<BackLink className="mb-0" href="/events">
					Events
				</BackLink>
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
						<EventMarks ended={ended} event={event} />
						<h1 className="text-balance font-display font-extrabold text-[clamp(2rem,8.6vw,3.25rem)] uppercase leading-[0.92]">
							{event.title}
						</h1>
						<div className="space-y-3">
							<WhenRow event={event} />
							<WhereRow event={event} server={server} />
						</div>
					</header>

					<RegisterCard
						detail={detail}
						ended={ended}
						now={now}
						signedIn={!!me}
					/>

					<Rating detail={detail} ended={ended} signedIn={!!me} />

					{perks.length > 0 ? (
						<Section title="During this event">
							<PerkList perks={perks} />
						</Section>
					) : null}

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

					{challenge ? (
						<EventPack
							pack={challenge}
							times={{ ...event, series: detail.series }}
						/>
					) : null}

					{contracts.length > 0 ? (
						<EventContracts contracts={contracts} />
					) : null}

					<div className="lg:hidden">
						<Extras detail={detail} />
					</div>

					<PageThread closed={event.deleted} id={event.id} type="event" />
				</div>
			</div>
		</div>
	);
}
