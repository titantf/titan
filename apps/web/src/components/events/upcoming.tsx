"use client";

import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { QueryState } from "@/components/site/query-state";
import { RememberedList } from "@/components/site/remembered-list";
import { useHydrated } from "@/hooks/use-hydrated";
import { useMe } from "@/hooks/use-me";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import { scrollBehavior } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { eventsRangeKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { zonedFormat } from "@/lib/zone";

import { EventGrid, EventGridSkeleton } from "./event-card";
import {
	applyFilters,
	EventFilters,
	eventTypes,
	useEventFilters,
} from "./event-filters";
import type { EventItem } from "./types";
import {
	addDays,
	isOver,
	listedOn,
	QUARTERS,
	type QuarterId,
	quarterRange,
	startOfDay,
	weekStrip,
} from "./utils";

type RangeId = "week" | QuarterId;

const isRange = (v: string | null): v is RangeId =>
	v === "week" || QUARTERS.some((q) => q.id === v);

// In the viewer's zone, as the dates on the cards.
const dayHeading = zonedFormat("en-GB", {
	day: "numeric",
	month: "long",
});
const weekday = zonedFormat("en-US", { weekday: "long" });

interface Group {
	day: Date;
	events: EventItem[];
	key: string;
}

function rangeFor(id: RangeId, zone: string) {
	if (id === "week") {
		const from = startOfDay(new Date(), zone);
		return { from, to: new Date(addDays(from, 7, zone).getTime() - 1) };
	}
	return quarterRange(id, new Date(), zone);
}

/** Week: 7 day buckets, each event in one of them. Quarter: one bucket per distinct start date. */
function groupEvents(
	id: RangeId,
	from: Date,
	events: EventItem[],
	zone: string
): Group[] {
	if (id === "week") {
		return Array.from({ length: 7 }, (_, i) => {
			const day = addDays(from, i, zone);
			return {
				day,
				events: events.filter((e) => listedOn(e, day, from, zone)),
				key: day.toISOString(),
			};
		});
	}
	const byDay = new Map<string, Group>();
	for (const e of events) {
		const day = startOfDay(new Date(e.startAt), zone);
		const key = day.toISOString();
		const group = byDay.get(key) ?? { day, events: [], key };
		group.events.push(e);
		byDay.set(key, group);
	}
	return [...byDay.values()].sort((a, b) => a.day.getTime() - b.day.getTime());
}

const scrollToDay = (key: string) =>
	document
		.getElementById(`day-${key}`)
		?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });

export function Upcoming() {
	const { data: me } = useMe();
	const filters = useEventFilters();
	const asked = filters.param("range");
	const range: RangeId = isRange(asked) ? asked : "week";
	const zone = useViewerZone();
	const { from, to } = useMemo(() => rangeFor(range, zone), [range, zone]);
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () =>
			api.get<{ items: EventItem[] }>("/api/events/range", {
				filter: "all",
				from: from.toISOString(),
				to: to.toISOString(),
			}),
		queryKey: eventsRangeKey(range, "all", from.toISOString()),
		refetchInterval: livePoll(120_000),
	});
	// The API sends the whole quarter; what is over in it is under Past (#4502).
	const events = useMemo(() => {
		const items = data?.items ?? [];
		const now = Date.now();
		return range === "week" ? items : items.filter((e) => !isOver(e, now));
	}, [data, range]);
	const types = useMemo(() => eventTypes(events), [events]);
	const shown = applyFilters(events, filters);
	const groups = groupEvents(range, from, shown, zone);
	const nonEmpty = groups.filter((g) => g.events.length > 0);
	const filtered = filters.going || !!filters.type;
	const hydrated = useHydrated();
	const strip = weekStrip(
		hydrated ? from : new Date(),
		hydrated ? zone : "UTC"
	);

	return (
		<RememberedList
			choices="type going"
			className="block"
			linkedBy="range"
			name="events-upcoming"
		>
			<section className="space-y-4">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<h2 className="font-display font-extrabold text-2xl uppercase leading-none">
						Upcoming
					</h2>
					<Tabs
						onValueChange={(v) =>
							filters.set("range", v === "week" ? null : String(v))
						}
						value={range}
					>
						<TabsList aria-label="Range">
							<TabsTrigger value="week">This week</TabsTrigger>
							{QUARTERS.map((q) => (
								<TabsTrigger key={q.id} title={q.months} value={q.id}>
									{q.label}
									<span className="hidden text-muted-foreground lg:inline">
										{q.months}
									</span>
								</TabsTrigger>
							))}
						</TabsList>
					</Tabs>
				</div>

				<EventFilters signedIn={!!me} types={types} />

				{range === "week" ? (
					<div className="grid grid-cols-7 gap-1">
						{groups.map((g, i) => (
							<button
								aria-current={i === 0 ? "date" : undefined}
								className={cn(
									"flex flex-col items-center rounded-xl py-2 text-xs transition-colors",
									i === 0
										? "bg-foreground text-background"
										: "bg-muted hover:bg-tint",
									i > 0 && g.events.length === 0 && "text-muted-foreground"
								)}
								key={g.key}
								onClick={() => scrollToDay(g.key)}
								type="button"
							>
								<span>{strip[i]?.weekday}</span>
								<span className="font-display font-extrabold text-lg tabular-nums leading-tight">
									{strip[i]?.day}
								</span>
								<span className="flex h-1.5 items-center">
									{g.events.length > 0 ? (
										<span className="block size-1.5 rounded-full bg-red-600" />
									) : null}
								</span>
								{data ? (
									<span className="sr-only">
										{countLabel(g.events.length, "event")}
									</span>
								) : null}
							</button>
						))}
					</div>
				) : null}

				<QueryState
					empty={
						<Empty className="rounded-2xl bg-muted/50 py-10">
							<EmptyHeader>
								<EmptyTitle>
									{filtered ? "No events match" : "Nothing planned yet"}
								</EmptyTitle>
								<EmptyDescription>
									{filtered
										? "Try All types, turn off Going or pick a longer range."
										: "Pick a longer range above, or host an event yourself."}
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					}
					error={error}
					errorTitle="Couldn't load upcoming events"
					isEmpty={nonEmpty.length === 0}
					loading={isPending}
					onRetry={() => refetch()}
					skeleton={<EventGridSkeleton />}
				>
					{null}
				</QueryState>
				<div className="space-y-8">
					{nonEmpty.map((g) => (
						<div
							className="scroll-mt-16 space-y-3"
							id={`day-${g.key}`}
							key={g.key}
						>
							<h3 className="flex items-baseline gap-2">
								<span className="font-semibold">{weekday.format(g.day)}</span>
								<span className="text-muted-foreground text-sm">
									{dayHeading.format(g.day)}
								</span>
							</h3>
							<EventGrid events={g.events} />
						</div>
					))}
				</div>
			</section>
		</RememberedList>
	);
}
