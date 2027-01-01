"use client";

import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { firstLoadError, QueryState } from "@/components/site/query-state";
import { RememberedList } from "@/components/site/remembered-list";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { eventsRangeKey } from "@/lib/live/query-keys";

import { EventGrid, EventGridSkeleton } from "./event-card";
import {
	applyFilters,
	EventFilters,
	eventTypes,
	useEventFilters,
} from "./event-filters";
import type { EventItem } from "./types";
import { addDays, isOver, startOfDay } from "./utils";

/**
 * The range API allows 100 days of 24 hours. One day of slack is for the zone,
 * one for the hour that a change of the clocks adds.
 */
const PAST_DAYS = 98;

/**
 * Community events that ended in the last few months, newest first, with the
 * same type and Going filters as Upcoming. Official events older than this
 * are in the Event history below it.
 */
export function PastEvents() {
	const { data: me } = useMe();
	const filters = useEventFilters();
	const from = useMemo(() => addDays(startOfDay(new Date()), -PAST_DAYS), []);
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () =>
			api.get<{ items: EventItem[] }>("/api/events/range", {
				filter: "all",
				from: from.toISOString(),
				to: new Date().toISOString(),
			}),
		queryKey: eventsRangeKey("past", "all", from.toISOString()),
		staleTime: 5 * 60_000,
	});
	const ended = useMemo(() => {
		const now = Date.now();
		return (data?.items ?? [])
			.filter((e) => isOver(e, now))
			.sort((a, b) => b.startAt.localeCompare(a.startAt));
	}, [data]);
	const types = useMemo(() => eventTypes(ended), [ended]);
	const shown = applyFilters(ended, filters);
	const filtered = filters.going || !!filters.type;
	return (
		<RememberedList
			choices="type going"
			className="block"
			linkedBy="range"
			name="events-past"
		>
			<section className="space-y-4">
				<div className="space-y-1">
					<h2 className="font-display font-extrabold text-2xl uppercase leading-none">
						Recently
					</h2>
					<p className="text-muted-foreground text-sm">
						Community events from the last three months.
					</p>
				</div>
				<EventFilters signedIn={!!me} types={types} />
				<QueryState
					empty={
						<Empty className="rounded-2xl bg-muted/50 py-10">
							<EmptyHeader>
								<EmptyTitle>
									{filtered ? "No events match" : "No recent events"}
								</EmptyTitle>
								<EmptyDescription>
									{filtered
										? "Try All types or turn off Going."
										: "Events that ended in the last three months show here."}
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					}
					error={firstLoadError({ data, error })}
					errorTitle="Couldn't load past events"
					isEmpty={shown.length === 0}
					loading={isPending}
					onRetry={() => refetch()}
					skeleton={<EventGridSkeleton />}
				>
					<EventGrid events={shown} />
				</QueryState>
			</section>
		</RememberedList>
	);
}
