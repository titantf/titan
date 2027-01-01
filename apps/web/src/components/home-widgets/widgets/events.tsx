"use client";

import type { EventItem, LiveAndSoon } from "@hype/contracts/events";
import { useQuery } from "@tanstack/react-query";
import { BellIcon, BellRingIcon, CalendarClockIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useMemo } from "react";

import { useEventAnswer } from "@/components/events/use-event-answer";
import {
	addDays,
	formatDate,
	shownStart,
	startOfDay,
	steamConnectUrl,
} from "@/components/events/utils";
import { GuildOnlyMark } from "@/components/guilds/guild-only-mark";
import { announceJoin } from "@/components/servers/announce-join";
import { durationLabel } from "@/components/supply/format";
import { useMe } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { api } from "@/lib/api-client";
import { bannerSrc } from "@/lib/art-src";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";
import { EVENTS_LIVE_KEY, eventsRangeKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { formatViewerDateTime } from "@/lib/utc";

import {
	WIDE_THUMB_PX,
	WidgetButton,
	WidgetCard,
	WidgetEmpty,
	WidgetLink,
	WidgetLoading,
	WidgetStatus,
	WidgetThumb,
} from "../widget-card";
import { firstLoad, WidgetFailed } from "../widget-failed";

/** "Ends in 1 h 20 min" for a running event (all day: until 23:59). */
export function endsInLabel(t: Translate, e: EventItem, nowMs: number): string {
	let end = e.endAt ? Date.parse(e.endAt) : null;
	if (e.allDay) {
		end = Date.parse(e.startAt) + 86_400_000 - 60_000;
	}
	return end !== null && end > nowMs
		? t("Ends in {time}", { time: durationLabel(end - nowMs) })
		: t("Live now");
}

/** The next 3 events of the week that have not started yet, soonest first. */
export function nextEvents(week: EventItem[], nowMs: number): EventItem[] {
	return week
		.filter((e) => Date.parse(e.startAt) > nowMs)
		.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
		.slice(0, 3);
}

/**
 * "Remind me" is the RSVP (`PUT /api/events/:id/rsvp`): the
 * push-event-reminders job notifies "yes" and "maybe" RSVPs 30 minutes before
 * the start. On sends "maybe" (off is no RSVP or "no", a "yes" is already
 * on), off clears it. Both cached lists change at once, then are read again.
 */
function RemindToggle({ event }: { event: EventItem }) {
	const t = useT();
	const on = event.myRsvp === "yes" || event.myRsvp === "maybe";
	const remind = useEventAnswer(event.id);
	const Icon = on ? BellRingIcon : BellIcon;
	return (
		<button
			aria-label={t("Remind me about {title}", { title: event.title })}
			aria-pressed={on}
			className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-pressed:text-brand-text"
			disabled={remind.isPending}
			onClick={() => remind.mutate(on ? null : "maybe")}
			title={
				on ? t("Notification 30 minutes before it starts") : t("Remind me")
			}
			type="button"
		>
			<Icon aria-hidden="true" className="size-4" />
		</button>
	);
}

/**
 * The one picture every event without a banner of its own shows (#977), so
 * each row has an image: the landing page's line-up scene, 640 x 360.
 */
export const DEFAULT_EVENT_BANNER = "/events/default-banner.webp";

/** A copy of the event's banner for the tile, or the shared default. */
export const eventThumb = (e: Pick<EventItem, "banner">) =>
	bannerSrc(e.banner.trim(), WIDE_THUMB_PX) || DEFAULT_EVENT_BANNER;

/** "Starts in 3 h 10 min" inside a day, else the date and time. */
function startLine(t: Translate, e: EventItem, nowMs: number): ReactNode {
	const left = Date.parse(e.startAt) - nowMs;
	if (!e.allDay && left > 0 && left < 86_400_000) {
		return t("Starts in {time}", { time: durationLabel(left) });
	}
	return (
		<time dateTime={e.startAt}>
			{e.allDay ? formatDate(shownStart(e)) : formatViewerDateTime(e.startAt)}
		</time>
	);
}

/**
 * One event: its banner (or the default), the title, then a state line
 * (a red Live badge and the time left, or a calendar mark and the start),
 * all linking to its page, then its button.
 */
function EventRow(props: {
	e: EventItem;
	end: ReactNode;
	live: boolean;
	meta: ReactNode;
}) {
	const t = useT();
	return (
		<li className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-background/70">
			<Link
				className="flex min-w-0 flex-1 items-center gap-3"
				href={`/events/${props.e.id}`}
			>
				<WidgetThumb
					fallback={DEFAULT_EVENT_BANNER}
					shape="wide"
					src={eventThumb(props.e)}
				/>
				<span className="min-w-0 flex-1">
					<span className="line-clamp-2 font-semibold text-sm">
						{props.e.title}
					</span>
					<span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs tabular-nums">
						{props.live ? (
							<WidgetStatus tone="live">{t("Live")}</WidgetStatus>
						) : (
							<CalendarClockIcon
								aria-hidden="true"
								className="size-3.5 shrink-0"
							/>
						)}
						<span className="truncate">{props.meta}</span>
						{props.e.guild ? <GuildOnlyMark /> : null}
					</span>
				</span>
			</Link>
			{props.end}
		</li>
	);
}

/**
 * Live and upcoming events. Running now: `GET /api/events` (LiveAndSoon) on
 * the events page's `EVENTS_LIVE_KEY`. Next: this week's
 * `GET /api/events/range` on the events page's own "This week, All" key (its
 * `soon` only covers the next hour), so the page and widget share one cache.
 */
export function EventsWidget() {
	const t = useT();
	const signedIn = Boolean(useMe().data);
	const now = useNow(1000);
	const zone = useViewerZone();
	// A page left open past midnight goes on to the new day.
	const today = startOfDay(new Date(now), zone).getTime();
	const from = useMemo(() => new Date(today), [today]);
	const liveQuery = useQuery({
		queryFn: () => api.get<LiveAndSoon>("/api/events"),
		queryKey: EVENTS_LIVE_KEY,
		refetchInterval: livePoll(60_000),
	});
	const weekQuery = useQuery({
		queryFn: () =>
			api.get<{ items: EventItem[] }>("/api/events/range", {
				filter: "all",
				from: from.toISOString(),
				to: new Date(addDays(from, 7, zone).getTime() - 1).toISOString(),
			}),
		queryKey: eventsRangeKey("week", "all", from.toISOString()),
		refetchInterval: livePoll(120_000),
	});
	const live = (liveQuery.data?.live ?? []).slice(0, 2);
	const next = nextEvents(weekQuery.data?.items ?? [], now);
	const card = (body: ReactNode) => (
		<WidgetCard
			action={<WidgetLink href="/events">{t("All events")}</WidgetLink>}
			title={t(HOME_WIDGET_TITLES.events)}
		>
			{body}
		</WidgetCard>
	);
	if (firstLoad(liveQuery) || firstLoad(weekQuery)) {
		return card(<WidgetLoading rows={3} />);
	}
	if (live.length + next.length === 0) {
		if (!(liveQuery.data && weekQuery.data)) {
			return card(
				<WidgetFailed icon={CalendarClockIcon} queries={[liveQuery, weekQuery]}>
					{t("Could not load the events.")}
				</WidgetFailed>
			);
		}
		return card(
			<WidgetEmpty icon={CalendarClockIcon}>
				{t("No events are running or scheduled.")}
			</WidgetEmpty>
		);
	}
	return card(
		<ul>
			{live.map((e) => (
				<EventRow
					e={e}
					end={
						e.serverIp ? (
							<WidgetButton
								external
								href={steamConnectUrl(e.serverIp)}
								onClick={announceJoin}
							>
								{t("Join")}
							</WidgetButton>
						) : (
							<WidgetButton href={`/events/${e.id}`}>{t("Open")}</WidgetButton>
						)
					}
					key={e.id}
					live
					meta={endsInLabel(t, e, now)}
				/>
			))}
			{next.map((e) => (
				<EventRow
					e={e}
					end={signedIn && e.canRegister ? <RemindToggle event={e} /> : null}
					key={e.id}
					live={false}
					meta={startLine(t, e, now)}
				/>
			))}
		</ul>
	);
}
