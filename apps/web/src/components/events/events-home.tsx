"use client";

import type { UpdatesPage } from "@hype/contracts/updates";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";

import { QueryError } from "@/components/site/query-state";
import { SectionVisit } from "@/components/site/section-visit";
import { api } from "@/lib/api-client";
import { EVENTS_LIVE_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { EventGrid } from "./event-card";
import { EventHistory } from "./event-history";
import { PastEvents } from "./past-events";
import type { LiveAndSoon } from "./types";
import { Upcoming } from "./upcoming";

export type EventsView = "upcoming" | "past";

const VIEWS: {
	href: "/events" | "/events?view=past";
	id: EventsView;
	label: string;
}[] = [
	{ href: "/events", id: "upcoming", label: "Upcoming" },
	{ href: "/events?view=past", id: "past", label: "Past" },
];

/** Upcoming or Past, as links so Back and Forward and shared links keep the view. */
function ViewTabs({ view }: { view: EventsView }) {
	return (
		<nav aria-label="Upcoming or past" className="flex">
			<div className="inline-flex rounded-full bg-muted p-1">
				{VIEWS.map((v) => (
					<Link
						aria-current={v.id === view ? "page" : undefined}
						className={cn(
							"inline-flex h-9 items-center rounded-full px-5 font-semibold text-sm transition-colors",
							v.id === view
								? "bg-background text-foreground shadow-sm"
								: "text-muted-foreground hover:text-foreground"
						)}
						href={v.href}
						key={v.id}
						scroll={false}
					>
						{v.label}
					</Link>
				))}
			</div>
		</nav>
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
	initial,
	view,
	history,
	years,
}: {
	initial: LiveAndSoon | null;
	view: EventsView;
	/** The first page of the official history (Past only). */
	history: UpdatesPage | null;
	years: readonly { count: number; year: number }[];
}) {
	return (
		<div className="space-y-8">
			<ViewTabs view={view} />
			{view === "past" ? (
				<div className="space-y-12">
					<PastEvents />
					{history && history.total > 0 ? (
						<EventHistory initial={history} years={years} />
					) : null}
				</div>
			) : (
				<SectionVisit section="events">
					<UpcomingView initial={initial} />
				</SectionVisit>
			)}
		</div>
	);
}
