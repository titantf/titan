"use client";

import { Badge } from "@hype/ui/components/badge";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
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
import { cn } from "@hype/ui/lib/utils";
import { useInfiniteQuery } from "@tanstack/react-query";
import { PencilIcon } from "lucide-react";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { zonedFormat } from "@/lib/zone";

import { TagList, VoteStatusBadge } from "./shared";
import type { MyVote, MyVotesPage } from "./types";

const DATE_FORMAT = zonedFormat("en-US", {
	dateStyle: "medium",
	timeStyle: "short",
});

const SAMPLE_TITLES = [
	"Should payload servers run 32 players on weekends?",
	"Bring back the winter map rotation",
	"New taunt contest: pick the finalists",
	"Which class needs a new contract set next?",
	"Allow custom name colours in the scoreboard",
	"Move the trading hub to its own server",
];

/** Layout only: a page of votes, never shown. */
const SAMPLE_VOTES: MyVote[] = SAMPLE_TITLES.map((title, n) => ({
	createdAt: "2026-11-20T12:00:00.000Z",
	deleted: false,
	endsAt: n % 2 === 0 ? "2026-12-20T12:00:00.000Z" : null,
	id: `sample-${n}`,
	result: n === 0 ? "pending" : "accepted",
	tags: n % 3 === 0 ? ["servers", "community"] : ["gameplay"],
	title,
	views: 1200 + n * 37,
}));

/** The end date has passed (votes without one never end). */
const hasEnded = (endsAt: string | null): boolean =>
	endsAt !== null && Date.parse(endsAt) <= Date.now();

/** "My Votes" table, newest first, endless (cursor pages). */
export function MyVotesTable({ initial }: { initial: MyVotesPage | null }) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: MyVotesPage) => last.nextCursor ?? undefined,
		initialData: initial
			? { pageParams: [undefined], pages: [initial] }
			: undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<MyVotesPage>("/api/workshop/votes/mine", {
				cursor: pageParam,
				limit: 50,
			}),
		queryKey: ["workshop", "votes", "mine"],
	});
	// biome-ignore lint/suspicious/noUnnecessaryConditions: data stays undefined until the first page loads when there is no server-rendered `initial`.
	const votes = query.data?.pages.flatMap((page) => page.items);
	return (
		<div className="space-y-3">
			<QueryView
				data={votes}
				empty={
					<Empty className="border">
						<EmptyHeader>
							<EmptyTitle>You have no votes</EmptyTitle>
							<EmptyDescription>
								Ask the community a question with a voting ticket.
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Link className={cn(buttonVariants())} href="/votes/new">
								New Vote
							</Link>
						</EmptyContent>
					</Empty>
				}
				error={query.error}
				errorTitle="Couldn't load your votes"
				isEmpty={(rows) => rows.length === 0}
				label="Loading your votes"
				loading={query.isPending}
				onRetry={() => query.refetch()}
				sample={SAMPLE_VOTES}
			>
				{(rows) => (
					<div className="rounded-lg bg-tint">
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Title</TableHead>
									<TableHead>Status</TableHead>
									<TableHead>Expires</TableHead>
									<TableHead>Created</TableHead>
									<TableHead className="text-right">Views</TableHead>
									<TableHead>Tags</TableHead>
									<TableHead className="w-10" />
								</TableRow>
							</TableHeader>
							<TableBody>
								{rows.map((v) => (
									<TableRow key={v.id}>
										<TableCell className="max-w-64">
											<Link
												className="block truncate font-medium hover:underline"
												href={`/votes/${v.id}`}
											>
												{v.title}
											</Link>
											{v.deleted ? (
												<Badge variant="destructive">Deleted</Badge>
											) : null}
										</TableCell>
										<TableCell>
											<VoteStatusBadge
												expired={hasEnded(v.endsAt)}
												result={v.result}
											/>
										</TableCell>
										<TableCell className="text-muted-foreground">
											{v.endsAt ? DATE_FORMAT.format(new Date(v.endsAt)) : "–"}
										</TableCell>
										<TableCell className="text-muted-foreground">
											<RelativeTime date={v.createdAt} />
										</TableCell>
										<TableCell className="text-right font-mono">
											<Num value={v.views} />
										</TableCell>
										<TableCell>
											<TagList tags={v.tags} />
										</TableCell>
										<TableCell>
											<Link
												aria-label="Edit"
												className={cn(
													buttonVariants({ size: "icon-sm", variant: "ghost" })
												)}
												href={`/votes/${v.id}/edit`}
											>
												<PencilIcon />
											</Link>
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</div>
				)}
			</QueryView>
			<InfiniteEnd
				count={votes?.length}
				noun="votes"
				query={query}
				skeletonClassName="h-10 rounded-md"
			/>
		</div>
	);
}
