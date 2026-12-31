"use client";

import { hasRole } from "@hype/auth/role-rank";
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
import type { ReactNode } from "react";
import { Num } from "@/components/core/num";
import { ViewerDate } from "@/components/core/viewer-date";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { roleOf } from "@/lib/staff-role";

import { TagList, VoteStatusBadge } from "./shared";
import type { MyVote, MyVotesPage } from "./types";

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

/** The end of a vote; one without an end date says so. */
export function VoteEnd({ endsAt }: Pick<MyVote, "endsAt">) {
	return endsAt ? <ViewerDate at={endsAt} format="time" /> : "Never";
}

function VoteStatus({ vote }: { vote: MyVote }) {
	return (
		<VoteStatusBadge expired={hasEnded(vote.endsAt)} result={vote.result} />
	);
}

/** The page of a deleted vote is for staff: nobody else gets a link to it. */
const opensFor = (vote: MyVote, staff: boolean): boolean =>
	staff || !vote.deleted;

/** The vote's title: a link to its page where the player can open it. */
function VoteTitle({
	vote,
	staff,
	className,
}: {
	vote: MyVote;
	staff: boolean;
	className: string;
}) {
	return opensFor(vote, staff) ? (
		<Link
			className={cn("font-medium hover:underline", className)}
			href={`/forum/votes/${vote.id}`}
		>
			{vote.title}
		</Link>
	) : (
		<span className={cn("font-medium", className)}>{vote.title}</span>
	);
}

function EditVote({ id }: Pick<MyVote, "id">) {
	return (
		<Link
			aria-label="Edit"
			className={cn(buttonVariants({ size: "icon-sm", variant: "ghost" }))}
			href={`/forum/votes/${id}/edit`}
		>
			<PencilIcon />
		</Link>
	);
}

interface VoteListProps {
	/** The viewer is staff, who can open a deleted vote. */
	staff: boolean;
	votes: readonly MyVote[];
}

/** Wide lists: the table. */
function VoteTable({ votes, staff }: VoteListProps) {
	return (
		<div className="@4xl:block hidden rounded-lg bg-tint">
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
					{votes.map((v) => (
						<TableRow key={v.id}>
							<TableCell className="max-w-64">
								<VoteTitle className="block truncate" staff={staff} vote={v} />
								{v.deleted ? (
									<Badge variant="destructive">Deleted</Badge>
								) : null}
							</TableCell>
							<TableCell>
								<VoteStatus vote={v} />
							</TableCell>
							<TableCell className="text-muted-foreground">
								<VoteEnd endsAt={v.endsAt} />
							</TableCell>
							<TableCell className="text-muted-foreground">
								<RelativeTime date={v.createdAt} />
							</TableCell>
							<TableCell className="text-right tabular-nums">
								<Num value={v.views} />
							</TableCell>
							<TableCell>
								<TagList tags={v.tags} />
							</TableCell>
							<TableCell>
								{opensFor(v, staff) ? <EditVote id={v.id} /> : null}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}

/** One label and value of a card. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="min-w-0">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="text-sm">{children}</dd>
		</div>
	);
}

/** Phones and tablets: one card per vote. */
function VoteCards({ votes, staff }: VoteListProps) {
	return (
		<ul className="@4xl:hidden space-y-2">
			{votes.map((v) => (
				<li className="space-y-2 rounded-lg bg-tint p-3" key={v.id}>
					<div className="flex items-start justify-between gap-2">
						<VoteTitle
							className="min-w-0 break-words text-sm"
							staff={staff}
							vote={v}
						/>
						{opensFor(v, staff) ? <EditVote id={v.id} /> : null}
					</div>
					<div className="flex flex-wrap items-center gap-1.5">
						<VoteStatus vote={v} />
						{v.deleted ? <Badge variant="destructive">Deleted</Badge> : null}
						<TagList tags={v.tags} />
					</div>
					<dl className="grid @lg:grid-cols-3 grid-cols-2 gap-x-3 gap-y-2">
						<Fact label="Expires">
							<VoteEnd endsAt={v.endsAt} />
						</Fact>
						<Fact label="Created">
							<RelativeTime date={v.createdAt} />
						</Fact>
						<Fact label="Views">
							<Num value={v.views} />
						</Fact>
					</dl>
				</li>
			))}
		</ul>
	);
}

/** The votes: a table where all of it fits, cards where it does not. */
export function VoteRows({ votes, staff }: VoteListProps) {
	return (
		<div className="@container">
			<VoteTable staff={staff} votes={votes} />
			<VoteCards staff={staff} votes={votes} />
		</div>
	);
}

/** "My Votes", newest first, endless (cursor pages). */
export function MyVotesTable({ initial }: { initial: MyVotesPage | null }) {
	const staff = hasRole(roleOf(useMe().data), "mod");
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
					<Empty className="bg-tint">
						<EmptyHeader>
							<EmptyTitle>You have no votes</EmptyTitle>
							<EmptyDescription>
								Ask the community a question with a voting ticket.
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Link className={cn(buttonVariants())} href="/forum/votes/new">
								New vote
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
				{(rows) => <VoteRows staff={staff} votes={rows} />}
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
