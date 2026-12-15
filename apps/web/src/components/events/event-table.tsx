"use client";

import { Badge } from "@hype/ui/components/badge";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { PencilIcon, RepeatIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Num } from "@/components/core/num";
import { Pager } from "@/components/core/pager";
import { QueryState } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { RsvpIcon } from "./event-card";
import { HostAvatar } from "./host-avatar";
import type { EventItem, EventPage } from "./types";
import { formatDateTime } from "./utils";

export function StatusBadge({ event }: { event: EventItem }) {
	if (event.deleted) {
		return <Badge variant="destructive">Deleted</Badge>;
	}
	if (event.pending) {
		return <Badge variant="outline">Pending</Badge>;
	}
	return null;
}

/** Paged table of events (My Events / Participated / admin review). */
export function EventTable({
	endpoint,
	query,
	showHost = false,
	showRsvp = false,
	editable = false,
	empty,
}: {
	endpoint: string;
	query?: Record<string, string>;
	showHost?: boolean;
	showRsvp?: boolean;
	editable?: boolean;
	empty: { title: string; description: React.ReactNode };
}) {
	const [page, setPage] = useState(1);
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<EventPage>(endpoint, { ...query, limit: 20, page }),
		queryKey: ["events", "table", endpoint, query, page],
	});
	if (!data) {
		return (
			<QueryState
				empty={null}
				error={error}
				errorTitle="Couldn't load events"
				isEmpty={false}
				loading={isPending}
				onRetry={() => refetch()}
				skeleton={<Skeleton className="h-48 w-full" />}
			>
				{null}
			</QueryState>
		);
	}
	if (data.items.length === 0) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyTitle>{empty.title}</EmptyTitle>
					<EmptyDescription>{empty.description}</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	return (
		<div className="space-y-3">
			<div className="rounded-lg border">
				<Table>
					<TableHeader>
						<TableRow>
							{showHost ? <TableHead>Host</TableHead> : null}
							<TableHead>Title</TableHead>
							<TableHead>Date</TableHead>
							<TableHead>Created</TableHead>
							<TableHead className="text-right">Views</TableHead>
							<TableHead>Tags</TableHead>
							{editable ? <TableHead className="w-10" /> : null}
						</TableRow>
					</TableHeader>
					<TableBody>
						{data.items.map((e) => (
							<TableRow key={e.id}>
								{showHost ? (
									<TableCell>
										<HostAvatar profile={e.host} showName />
									</TableCell>
								) : null}
								<TableCell className="max-w-72">
									<div className="flex items-center gap-1.5">
										<Link
											className="truncate font-medium hover:underline"
											href={`/events/${e.id}`}
											prefetch={false}
										>
											{e.title}
										</Link>
										{e.recurring ? (
											<RepeatIcon
												aria-label="Recurring"
												className="size-3.5 shrink-0 text-muted-foreground"
											/>
										) : null}
										{showRsvp ? <RsvpIcon response={e.myRsvp} /> : null}
										<StatusBadge event={e} />
									</div>
								</TableCell>
								<TableCell className="whitespace-nowrap text-muted-foreground text-xs">
									{formatDateTime(e.startAt)} →{" "}
									{e.endAt ? formatDateTime(e.endAt) : "-"}
								</TableCell>
								<TableCell
									className="whitespace-nowrap text-muted-foreground text-xs"
									title={formatDateTime(e.createdAt)}
								>
									<RelativeTime date={e.createdAt} />
								</TableCell>
								<TableCell className="text-right tabular-nums">
									<Num value={e.views} />
								</TableCell>
								<TableCell>
									<div className="flex flex-wrap gap-1">
										{e.tags.map((t) => (
											<Badge key={t} variant="outline">
												{t}
											</Badge>
										))}
									</div>
								</TableCell>
								{editable ? (
									<TableCell>
										<Link
											aria-label="Edit"
											className={buttonVariants({
												size: "icon-sm",
												variant: "ghost",
											})}
											href={`/events/${e.id}/edit`}
										>
											<PencilIcon />
										</Link>
									</TableCell>
								) : null}
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
			{data.pages > 1 ? (
				<Pager onPage={setPage} page={data.page} pages={data.pages} />
			) : null}
		</div>
	);
}
