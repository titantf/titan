"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { QueryState } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { scrollBehavior } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { eventsRangeKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { EventGrid, EventGridSkeleton } from "./event-card";
import type { EventItem } from "./types";
import type { QuarterId } from "./utils";
import { addDays, onDay, QUARTERS, quarterRange, startOfDay } from "./utils";

type RangeId = "week" | QuarterId;

const dayHeading = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	year: "numeric",
});
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const weekdayShort = new Intl.DateTimeFormat("en-US", { weekday: "short" });

interface Group {
	day: Date;
	events: EventItem[];
	key: string;
}

function rangeFor(id: RangeId) {
	if (id === "week") {
		const from = startOfDay(new Date());
		return { from, to: new Date(addDays(from, 7).getTime() - 1) };
	}
	return quarterRange(id);
}

/** Week: 7 day buckets. Quarter: one bucket per distinct start date. */
function groupEvents(id: RangeId, from: Date, events: EventItem[]): Group[] {
	if (id === "week") {
		return Array.from({ length: 7 }, (_, i) => {
			const day = addDays(from, i);
			return {
				day,
				events: events.filter((e) => onDay(e, day)),
				key: day.toISOString(),
			};
		});
	}
	const byDay = new Map<string, Group>();
	for (const e of events) {
		const day = startOfDay(new Date(e.startAt));
		const key = day.toISOString();
		const group = byDay.get(key) ?? { day, events: [], key };
		group.events.push(e);
		byDay.set(key, group);
	}
	return [...byDay.values()].sort((a, b) => a.day.getTime() - b.day.getTime());
}

const scrollToDay = (key: string) =>
	document
		// biome-ignore lint/style/useDomQuerySelector: the id is data, and getElementById needs no CSS escaping for it
		.getElementById(`day-${key}`)
		?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });

export function Upcoming() {
	const { data: me } = useMe();
	const [range, setRange] = useState<RangeId>("week");
	const [filter, setFilter] = useState<"all" | "going">("all");
	const { from, to } = useMemo(() => rangeFor(range), [range]);
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () =>
			api.get<{ items: EventItem[] }>("/api/events/range", {
				filter,
				from: from.toISOString(),
				to: to.toISOString(),
			}),
		queryKey: eventsRangeKey(range, filter, from.toISOString()),
		refetchInterval: livePoll(120_000),
	});
	const groups = useMemo(
		() => groupEvents(range, from, data?.items ?? []),
		[range, from, data]
	);
	const nonEmpty = groups.filter((g) => g.events.length > 0);

	return (
		<section>
			<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
				<h2 className="text-sm font-semibold">Upcoming</h2>
				<div className="flex flex-wrap items-center gap-2">
					{me ? (
						<div className="flex rounded-lg border p-0.5">
							{(["all", "going"] as const).map((f) => (
								<Button
									key={f}
									onClick={() => setFilter(f)}
									size="xs"
									variant={filter === f ? "secondary" : "ghost"}
								>
									{f === "all" ? "All" : "Going"}
								</Button>
							))}
						</div>
					) : null}
					<Tabs onValueChange={(v) => setRange(v as RangeId)} value={range}>
						<TabsList>
							<TabsTrigger value="week">This Week</TabsTrigger>
							{QUARTERS.map((q) => (
								<TabsTrigger key={q.id} title={q.months} value={q.id}>
									{q.label}
									<span className="text-muted-foreground hidden md:inline">
										{q.months}
									</span>
								</TabsTrigger>
							))}
						</TabsList>
					</Tabs>
				</div>
			</div>

			{range === "week" ? (
				<div className="mb-4 grid grid-cols-7 gap-1">
					{groups.map((g, i) => (
						<button
							className={cn(
								"hover:bg-muted flex flex-col items-center rounded-md border py-1.5 text-xs transition-colors",
								i === 0 && "border-foreground",
								g.events.length === 0 && "text-muted-foreground"
							)}
							key={g.key}
							onClick={() => scrollToDay(g.key)}
							type="button"
						>
							<span>{weekdayShort.format(g.day)}</span>
							<span className="text-base font-semibold">{g.day.getDate()}</span>
							<span className="h-1.5">
								{g.events.length > 0 ? (
									<span className="bg-foreground block size-1 rounded-full" />
								) : null}
							</span>
						</button>
					))}
				</div>
			) : null}

			<QueryState
				empty={
					<Empty className="border border-dashed py-10">
						<EmptyHeader>
							<EmptyTitle>There are no events</EmptyTitle>
							<EmptyDescription>
								Try changing your filter to "All" or host an event yourself.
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
			<div className="space-y-6">
				{nonEmpty.map((g) => (
					<div className="scroll-mt-16" id={`day-${g.key}`} key={g.key}>
						<h3 className="mb-2 flex items-baseline gap-2 border-b pb-1 text-sm font-medium">
							{dayHeading.format(g.day)}
							<span className="text-muted-foreground text-xs font-normal">
								{weekday.format(g.day)}
							</span>
						</h3>
						<EventGrid events={g.events} />
					</div>
				))}
			</div>
		</section>
	);
}
