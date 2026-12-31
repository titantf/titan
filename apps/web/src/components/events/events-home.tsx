"use client";

import type { UpdatesPage } from "@hype/contracts/updates";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { QueryError } from "@/components/site/query-state";
import { SectionVisit } from "@/components/site/section-visit";
import { SubNav } from "@/components/site/sub-nav";
import { EVENTS_PAGES, type EventsView } from "@/config/events-pages";
import { api } from "@/lib/api-client";
import { EVENTS_LIVE_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { EventGrid } from "./event-card";
import { EventHistory } from "./event-history";
import { PastEvents } from "./past-events";
import type { LiveAndSoon } from "./types";
import { Upcoming } from "./upcoming";

const VIEWS: readonly EventsView[] = ["upcoming", "past"];

/** Upcoming or Past, a page each. */
function ViewTabs({ view }: { view: EventsView }) {
	return (
		<SubNav
			items={VIEWS.map((v) => ({
				active: v === view,
				href: EVENTS_PAGES[v].path,
				title: EVENTS_PAGES[v].tab,
			}))}
			label="Upcoming or past"
			scroll={false}
		/>
	);
}

function Heading({ children, dot }: { children: ReactNode; dot?: boolean }) {
	return (
		<h2 className="flex items-center gap-2.5 font-display font-extrabold text-2xl uppercase leading-none">
			{dot ? (
				<span className="relative flex size-2.5">
					<span className="absolute inline-flex size-full animate-ping rounded-full bg-red-500 opacity-60 motion-reduce:hidden" />
					<span className="relative inline-flex size-2.5 rounded-full bg-red-600" />
				</span>
			) : null}
			{children}
		</h2>
	);
}

/** Live now and Starting next (updated live; polls every minute without the live stream), then Upcoming. */
function UpcomingView({ initial }: { initial: LiveAndSoon | null }) {
	const { data, error, refetch } = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<LiveAndSoon>("/api/events"),
		queryKey: EVENTS_LIVE_KEY,
		refetchInterval: livePoll(60_000),
	});
	const live = data?.live ?? [];
	const soon = data?.soon ?? [];
	return (
		<div className="space-y-10">
			{error && !data ? (
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title="Couldn't load live events"
				/>
			) : null}
			{live.length > 0 ? (
				<section className="space-y-4">
					<Heading dot>Live now</Heading>
					<EventGrid events={live} />
				</section>
			) : null}
			{soon.length > 0 ? (
				<section className="space-y-4">
					<Heading>Starting next</Heading>
					<EventGrid events={soon} />
				</section>
			) : null}
			<Upcoming />
		</div>
	);
}

/**
 * The events landing (#1059): Upcoming (live, next and the calendar ahead)
 * or Past (recent community events, then the official history), as card
 * grids with type and Going filters.
 */
export function EventsHome({
	initial = null,
	view,
	history,
	years = [],
}: {
	/** What is live and next (Upcoming only). */
	initial?: LiveAndSoon | null;
	view: EventsView;
	/**
	 * The first page of the official history (Past only). Null: there is none to
	 * show; absent: it could not be read, and the browser asks again.
	 */
	history?: UpdatesPage | null;
	years?: readonly { count: number; year: number }[];
}) {
	return (
		<div className="space-y-8">
			<ViewTabs view={view} />
			{view === "past" ? (
				<div className="space-y-12">
					<PastEvents />
					{history === null || history?.total === 0 ? null : (
						<EventHistory initial={history} years={years} />
					)}
				</div>
			) : (
				<SectionVisit section="events">
					<UpcomingView initial={initial} />
				</SectionVisit>
			)}
		</div>
	);
}
