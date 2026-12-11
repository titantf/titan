import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { ListIcon, PlusIcon, SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import type {
	VoteBoard,
	VoteCard as VoteCardData,
} from "@/components/workshop/types";
import { VoteCard } from "@/components/workshop/vote-card";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description: "Vote on community questions and shape the future of Titan.",
	title: "Voting Board",
};

function Column({ title, votes }: { title: string; votes: VoteCardData[] }) {
	return (
		<section className="space-y-3">
			<h2 className="text-sm font-medium">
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

export default async function VotesPage({
	searchParams,
}: {
	searchParams: Promise<{ search?: string }>;
}) {
	const { search } = await searchParams;
	const board = await apiGet<VoteBoard>("/api/workshop/votes", {
		search: search || undefined,
	});
	return (
		<PageContainer>
			<PageHeader
				actions={
					<>
						<Link
							className={cn(buttonVariants({ variant: "outline" }))}
							href="/votes/my"
						>
							<ListIcon />
							My Votes
						</Link>
						<Link className={cn(buttonVariants())} href="/votes/new">
							<PlusIcon />
							New Vote
						</Link>
					</>
				}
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
					<h2 className="text-sm font-medium">Featured</h2>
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
