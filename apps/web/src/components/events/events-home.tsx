"use client";

import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { Loader2Icon, RadioIcon } from "lucide-react";

import { QueryState } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { EVENTS_LIVE_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { EventGrid } from "./event-card";
import type { LiveAndSoon } from "./types";
import { Upcoming } from "./upcoming";
import { formatDate } from "./utils";

function SectionTitle({
	icon,
	title,
	hint,
}: {
	icon: React.ReactNode;
	title: string;
	hint?: string;
}) {
	return (
		<div className="mb-3 flex items-baseline gap-2">
			<h2 className="flex items-center gap-2 font-semibold text-sm">
				{icon}
				{title}
			</h2>
			{hint ? (
				<span
					className="text-muted-foreground text-xs"
					suppressHydrationWarning
				>
					{hint}
				</span>
			) : null}
		</div>
	);
}

/** Calendar landing: Live Now, Starting next and Upcoming (updated live; polls every minute without the live stream). */
export function EventsHome({ initial }: { initial: LiveAndSoon | null }) {
	const { data, error, isPending, refetch } = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<LiveAndSoon>("/api/events"),
		queryKey: EVENTS_LIVE_KEY,
		refetchInterval: livePoll(60_000),
	});
	const live = data?.live ?? [];
	const soon = data?.soon ?? [];
	return (
		<div className="space-y-8">
			<section>
				<SectionTitle
					hint={formatDate(new Date())}
					icon={<RadioIcon className="size-4 text-red-600" />}
					title="Live Now"
				/>
				<QueryState
					empty={
						<Empty className="border border-dashed py-8">
							<EmptyHeader>
								<EmptyTitle>Nothing live right now</EmptyTitle>
								<EmptyDescription>
									Check the upcoming events below.
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					}
					error={data ? null : error}
					errorTitle="Couldn't load live events"
					isEmpty={live.length === 0}
					loading={isPending}
					onRetry={() => refetch()}
					skeleton={<Skeleton className="h-40 w-full" />}
				>
					<EventGrid events={live} />
				</QueryState>
			</section>
			{soon.length > 0 ? (
				<section>
					<SectionTitle
						hint="in the next hour"
						icon={<Loader2Icon className="size-4 animate-spin" />}
						title="Starting next"
					/>
					<EventGrid events={soon} />
				</section>
			) : null}
			<Upcoming />
		</div>
	);
}
