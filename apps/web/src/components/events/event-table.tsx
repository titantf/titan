"use client";

import { Badge } from "@hype/ui/components/badge";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useInfiniteQuery } from "@tanstack/react-query";
import { PencilIcon, RepeatIcon } from "lucide-react";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { GuildOnlyMark } from "@/components/guilds/guild-only-mark";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { RsvpIcon, TagList } from "./event-card";
import { EventRange } from "./event-range";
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

function RepeatMark() {
	return (
		<RepeatIcon
			aria-label="Recurring"
			className="size-3.5 shrink-0 text-muted-foreground"
		/>
	);
}

function EditLink({ id }: { id: string }) {
	return (
		<Link
			aria-label="Edit"
			className={buttonVariants({ size: "icon-sm", variant: "ghost" })}
			href={`/events/${id}/edit`}
		>
			<PencilIcon />
		</Link>
	);
}

interface EventColumns {
	editable?: boolean;
	showHost?: boolean;
	showRsvp?: boolean;
}

/**
 * The same events where the table has no room (a phone, a tablet): the whole
 * title, then its dates, host and tags under it. A tap on a row opens it.
 */
export function EventRows({
	editable = false,
	events,
	showHost = false,
	showRsvp = false,
}: EventColumns & { events: EventItem[] }) {
	return (
		<ul className="overflow-hidden rounded-lg bg-tint xl:hidden">
			{events.map((e) => (
				<li
					className="relative flex items-center gap-3 px-4 py-3 even:bg-tint"
					key={e.id}
				>
					<div className="min-w-0 flex-1 space-y-1">
						<div className="flex items-center gap-1.5">
							<Link
								className="wrap-anywhere min-w-0 font-medium outline-none after:absolute after:inset-0 hover:underline focus-visible:underline"
								href={`/events/${e.id}`}
								prefetch={false}
							>
								{e.title}
							</Link>
							{e.recurring ? <RepeatMark /> : null}
							{e.guild ? <GuildOnlyMark /> : null}
							{showRsvp ? <RsvpIcon response={e.myRsvp} /> : null}
							<StatusBadge event={e} />
						</div>
						<p className="text-muted-foreground text-xs">
							<EventRange event={e} />
						</p>
						{showHost ? (
							<div className="flex min-w-0">
								<HostAvatar
									className="relative z-1"
									profile={e.host}
									showName
								/>
							</div>
						) : null}
						<TagList tags={e.tags} />
					</div>
					{editable ? (
						<div className="relative z-1 shrink-0">
							<EditLink id={e.id} />
						</div>
					) : null}
				</li>
			))}
		</ul>
	);
}

/** Endless table of events (My Events / Participated / admin review). */
export function EventTable({
	endpoint,
	query,
	showHost = false,
	showRsvp = false,
	editable = false,
	empty,
}: EventColumns & {
	endpoint: string;
	query?: Record<string, string>;
	empty: { title: string; description: React.ReactNode };
}) {
	// Endless (#873): the next 20 load as the end of the table nears.
	const list = useInfiniteQuery({
		getNextPageParam: nextPageParam,
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<EventPage>(endpoint, { ...query, limit: 20, page: pageParam }),
		queryKey: ["events", "table", endpoint, query, "list"],
	});
	const { isPending, refetch } = list;
	const data = list.data
		? { items: uniqueItems(list.data.pages, (e) => e.id) }
		: undefined;
	if (!data) {
		return (
			<QueryState
				empty={null}
				error={firstLoadError(list)}
				errorTitle="Couldn't load events"
				isEmpty={false}
				loading={isPending}
				onRetry={() => refetch()}
				skeleton={
					<div aria-busy className="space-y-2">
						<span className="sr-only">Loading events</span>
						<SkeletonList className="h-20 rounded-lg xl:h-10" count={5} />
					</div>
				}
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
			<EventRows
				editable={editable}
				events={data.items}
				showHost={showHost}
				showRsvp={showRsvp}
			/>
			<div className="rounded-lg bg-tint max-xl:hidden">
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
										{e.recurring ? <RepeatMark /> : null}
										{e.guild ? <GuildOnlyMark /> : null}
										{showRsvp ? <RsvpIcon response={e.myRsvp} /> : null}
										<StatusBadge event={e} />
									</div>
								</TableCell>
								<TableCell className="whitespace-nowrap text-muted-foreground text-xs">
									<EventRange event={e} />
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
										<EditLink id={e.id} />
									</TableCell>
								) : null}
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
			<InfiniteEnd
				count={data.items.length}
				noun="events"
				query={list}
				skeletonClassName="h-10 rounded-md"
			/>
		</div>
	);
}
