"use client";

import { Badge } from "@hype/ui/components/badge";
import { Skeleton } from "@hype/ui/components/skeleton";
import { TableRow } from "@hype/ui/components/table";
import { useInfiniteQuery } from "@tanstack/react-query";

import { StackCell } from "@/components/admin/kit/stack-table";
import { formatUsd } from "@/components/commerce/format";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

import { donationItems } from "../panel/view";
import type { AdminDonation, Paged } from "../types";
import { PlayerName } from "./admin-cells";
import { ADMIN_KEY } from "./admin-rules";
import { type AdminColumn, AdminTable } from "./admin-table";

const COLUMNS: AdminColumn[] = [
	{ label: "Received" },
	{ label: "Player" },
	{ label: "Items" },
	{ label: "Value", numeric: true },
];

/** Items given to the bot for nothing: offers without an order code. */
export function DonationsTab() {
	const donations = useInfiniteQuery({
		getNextPageParam: (last: Paged<AdminDonation>) => nextPageParam(last),
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<Paged<AdminDonation>>("/api/tradebot/admin/donations", {
				limit: 50,
				page: pageParam,
			}),
		queryKey: [...ADMIN_KEY, "donations"],
		// The bot adds and reverses donations while staff watch.
		refetchInterval: livePoll(20_000),
	});
	if (donations.isPending) {
		return <Skeleton className="h-64 w-full" />;
	}
	if (!donations.data) {
		return (
			<QueryError error={donations.error} onRetry={() => donations.refetch()} />
		);
	}
	const items = uniqueItems(donations.data.pages, (d) => d.id);
	return (
		<AdminTable
			columns={COLUMNS}
			empty="No donations yet."
			end={
				<InfiniteEnd
					count={items.length}
					noun="donations"
					query={donations}
					skeletonClassName="h-12 rounded-md"
				/>
			}
			rows={items.map((d) => (
				<TableRow key={d.id}>
					<StackCell className="text-muted-foreground" label="Received">
						<RelativeTime date={d.at} />
					</StackCell>
					<StackCell lead>
						<PlayerName name={d.name} steamId={d.steamId} userId={d.userId} />
					</StackCell>
					<StackCell className="max-w-md whitespace-normal" label="Items">
						{donationItems(d.items)}{" "}
						{d.reversed ? (
							<Badge variant="destructive">reversed on Steam</Badge>
						) : null}
					</StackCell>
					<StackCell className="text-right tabular-nums" label="Value">
						{d.valueCents > 0 ? formatUsd(d.valueCents) : "No price"}
					</StackCell>
				</TableRow>
			))}
			stack="xl"
		/>
	);
}
