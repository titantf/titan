import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon, SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { SubNav } from "@/components/site/sub-nav";
import { MyVotesTable } from "@/components/workshop/my-votes";
import type {
	MyVotesPage,
	VoteBoard,
	VoteCard as VoteCardData,
} from "@/components/workshop/types";
import { VoteCard } from "@/components/workshop/vote-card";
import { apiGet } from "@/lib/api";
import { getMe } from "@/lib/session";

interface Props {
	searchParams: Promise<{ search?: string; scope?: string }>;
}

const isMine = (scope: string | undefined) => scope === "mine";

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	return isMine((await searchParams).scope)
		? { description: "Votes you created.", title: "My Votes" }
		: {
				description:
					"Vote on community questions and shape the future of Titan.",
				title: "Voting Board",
			};
}

/** The board and your own votes, one tab each (/votes/my redirects here). */
function VotesTabs() {
	return (
		<SubNav
			items={[
				{ exact: true, href: "/votes", title: "Board" },
				{ href: "/votes?scope=mine", title: "Your votes" },
			]}
			label="Votes"
		/>
	);
}

const newVote = (
	<Link className={cn(buttonVariants())} href="/votes/new">
		<PlusIcon />
		New Vote
	</Link>
);

/** `?scope=mine`: the votes you created. */
async function MyVotes() {
	const me = await getMe();
	// A failed first page renders the client's retryable error state.
	const initial = me
		? await apiGet<MyVotesPage>("/api/workshop/votes/mine", {
				limit: 50,
			}).catch(() => null)
		: null;
	return (
		<PageContainer>
			<VotesTabs />
			<PageHeader
				actions={newVote}
				description="Votes you created."
				title="My Votes"
			/>
			{me ? (
				<MyVotesTable initial={initial} />
			) : (
				<SignInRequired callbackURL="/votes?scope=mine" />
			)}
		</PageContainer>
	);
}

function Column({ title, votes }: { title: string; votes: VoteCardData[] }) {
	return (
		<section className="space-y-3">
			<h2 className="font-medium text-sm">
				{title} <span className="text-muted-foreground">({votes.length})</span>
			</h2>
			{votes.length === 0 ? (
				<Empty className="border">
					<EmptyHeader>
						<EmptyTitle>Nothing here</EmptyTitle>
						<EmptyDescription>No {title.toLowerCase()} votes.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="grid gap-3">
					{votes.map((v) => (
						<VoteCard key={v.id} vote={v} />
					))}
				</div>
			)}
		</section>
	);
}

export default async function VotesPage({ searchParams }: Props) {
	const { search, scope } = await searchParams;
	if (isMine(scope)) {
		return <MyVotes />;
	}
	const board = await apiGet<VoteBoard>("/api/workshop/votes", {
		search: search || undefined,
	});
	return (
		<PageContainer>
			<VotesTabs />
			<PageHeader
				actions={newVote}
				description="Community questions. Vote, earn payouts and use voting tickets to back your choice."
				title="Voting Board"
			/>
			<form action="/votes" className="mb-6 flex max-w-md gap-2">
				<Input
					aria-label="Search votes"
					defaultValue={search ?? ""}
					maxLength={100}
					name="search"
					placeholder="Search votes…"
				/>
				<Button aria-label="Search" size="icon" type="submit" variant="outline">
					<SearchIcon />
				</Button>
			</form>
			{board.featured.length > 0 ? (
				<section className="mb-8 space-y-3">
					<h2 className="font-medium text-sm">Featured</h2>
					<div className="grid gap-3 md:grid-cols-2">
						{board.featured.map((v) => (
							<VoteCard key={v.id} vote={v} />
						))}
					</div>
				</section>
			) : null}
			<div className="grid gap-8 md:grid-cols-2">
				<Column title="Open" votes={board.open} />
				<Column title="Closed" votes={board.closed} />
			</div>
		</PageContainer>
	);
}
