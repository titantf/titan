"use client";

import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { describeActivity } from "@/lib/activity-text";
import { api } from "@/lib/api-client";
import { activitiesAfterKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import type { ActivityItem } from "./types";
import { UserChip } from "./user-chip";

/** Public activity feed; asks `?after=<newest id>` for new entries on each live hint (every 15 s without the live stream). */
export function ActivityFeed({ initial }: { initial: ActivityItem[] }) {
	const [items, setItems] = useState(initial);
	const newest = items[0]?.id;
	const poll = useQuery({
		// The server rendered `initial` just now: nothing is newer yet, so
		// the first request waits for the first poll instead of mount.
		initialData: { items: [] },
		queryFn: () =>
			api.get<{ items: ActivityItem[] }>("/api/core/activities", {
				after: newest,
				limit: 20,
			}),
		queryKey: activitiesAfterKey(newest),
		refetchInterval: livePoll(15_000),
		retry: false,
	});
	useEffect(() => {
		const fresh = poll.data?.items ?? [];
		if (fresh.length > 0) {
			setItems((prev) => {
				const seen = new Set(prev.map((p) => p.id));
				return [...fresh.filter((f) => !seen.has(f.id)), ...prev].slice(0, 50);
			});
		}
	}, [poll.data]);

	// Types without feed copy are hidden, never shown as their internal key.
	const rows = items.flatMap((item) => {
		const described = describeActivity(item);
		return described ? [{ ...described, item }] : [];
	});
	if (rows.length === 0) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyTitle>No activity yet</EmptyTitle>
					<EmptyDescription>
						Wins, drops and community moments will appear here.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	return (
		<ul className="divide-y">
			{rows.map(({ item, text, href }) => (
				<li className="flex items-center gap-3 py-2.5" key={item.id}>
					{item.actor ? (
						<UserChip className="max-w-48 shrink-0" user={item.actor} />
					) : null}
					<span className="min-w-0 flex-1 truncate text-muted-foreground text-sm">
						{href ? (
							<Link
								className="hover:underline"
								href={href as Route}
								prefetch={false}
							>
								{text}
							</Link>
						) : (
							text
						)}
					</span>
					<RelativeTime
						className="shrink-0 text-muted-foreground text-xs"
						date={item.createdAt}
					/>
				</li>
			))}
		</ul>
	);
}
