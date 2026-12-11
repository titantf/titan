"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button, buttonVariants } from "@hype/ui/components/button";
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
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";

import { StatusBadge, TagList } from "./shared";
import type { MyVote, MyVotesPage } from "./types";

const DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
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

/** "My Votes" table, newest first, with "Load more" (cursor pages). */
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
					<div className="rounded-lg border">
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
											<StatusBadge result={v.result} />
										</TableCell>
										<TableCell className="text-muted-foreground">
											{v.endsAt ? DATE_FORMAT.format(new Date(v.endsAt)) : "–"}
										</TableCell>
										<TableCell className="text-muted-foreground">
											<RelativeTime date={v.createdAt} />
										</TableCell>
										<TableCell className="text-right font-mono">
											{formatNumber(v.views)}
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
			{query.hasNextPage ? (
				<div className="flex justify-center">
					<Button
						disabled={query.isFetchingNextPage}
						onClick={() => query.fetchNextPage()}
						size="sm"
						variant="outline"
					>
						Load more
					</Button>
				</div>
			) : null}
		</div>
	);
}
