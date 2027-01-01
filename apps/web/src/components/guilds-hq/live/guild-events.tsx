"use client";

import { buttonVariants } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { CalendarPlusIcon } from "lucide-react";
import Link from "next/link";

import { EventGrid } from "@/components/events/event-card";
import type { EventItem } from "@/components/events/types";
import { guildEventsRange, isOver } from "@/components/events/utils";
import { useNow } from "@/hooks/use-now";
import { api } from "@/lib/api-client";
import { EVENTS_RANGE_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

interface Events {
	items: EventItem[];
}

/**
 * The events of the viewer's own guild that run or are planned (#6338), only
 * for its members. Without one only the officers see it, with the button that
 * plans one.
 */
export function GuildEvents({
	initial,
	plans,
}: {
	initial: Events | null;
	/** The viewer may plan events for the guild. */
	plans: boolean;
}) {
	const now = useNow(30_000);
	const { data } = useQuery({
		initialData: initial ?? undefined,
		queryFn: () =>
			api.get<Events>("/api/events/range", guildEventsRange(Date.now())),
		queryKey: [...EVENTS_RANGE_KEY, "guild"],
		refetchInterval: livePoll(120_000),
	});
	const events = (data?.items ?? []).filter((e) => !isOver(e, now));
	if (!(plans || events.length > 0)) {
		return null;
	}
	return (
		<section
			aria-labelledby="guild-events-title"
			className="space-y-4"
			id="events"
		>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2
					className="font-display font-extrabold text-xl uppercase leading-none"
					id="guild-events-title"
				>
					Events
				</h2>
				{plans ? (
					<Link
						className={buttonVariants({ size: "sm", variant: "secondary" })}
						href="/events/new?for=guild"
					>
						<CalendarPlusIcon /> Plan an event
					</Link>
				) : null}
			</div>
			{events.length > 0 ? (
				<EventGrid events={events} />
			) : (
				<p className="text-muted-foreground text-sm">
					Nothing planned. Only members of the guild see the events you plan
					here.
				</p>
			)}
		</section>
	);
}
