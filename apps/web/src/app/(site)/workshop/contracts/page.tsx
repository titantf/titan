// Player Jobs board: live contracts players designed and paid for (Workshop).
import {
	PLAYER_CONTRACT_CLASSES,
	PLAYER_CONTRACT_LAW_CODES,
	PLAYER_CONTRACT_SORTS,
} from "@hype/contracts/player-contract-rules";
import type { PlayerContractBoard } from "@hype/contracts/player-contracts";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { cn } from "@hype/ui/lib/utils";
import { BriefcaseIcon, PlusIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { BoardControls } from "@/components/player-contracts/board-controls";
import { JobCard } from "@/components/player-contracts/job-card";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";
import { formatNumber } from "@/lib/format";

export const metadata: Metadata = {
	description:
		"Contracts designed and paid for by players. Take one in game from the ConTracker and get paid from the author's escrow.",
	title: "Player Jobs",
};

const NUMBER_RE = /^\d{1,7}$/u;

type SearchParams = Record<string, string | string[] | undefined>;

const ALLOWED: Record<string, readonly string[] | null> = {
	class: PLAYER_CONTRACT_CLASSES,
	code: PLAYER_CONTRACT_LAW_CODES,
	minRewardCents: null,
	page: null,
	sort: PLAYER_CONTRACT_SORTS,
};

function cleanQuery(params: SearchParams): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [key, allowed] of Object.entries(ALLOWED)) {
		const value = params[key];
		if (typeof value !== "string" || !value) {
			continue;
		}
		if (allowed ? allowed.includes(value) : NUMBER_RE.test(value)) {
			out[key] = value;
		}
	}
	return out;
}

function pageHref(query: Record<string, string>, page: number): Route {
	const qs = new URLSearchParams({ ...query, page: String(page) });
	return `/workshop/contracts?${qs.toString()}` as Route;
}

export default async function PlayerJobsPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>;
}) {
	const query = cleanQuery(await searchParams);
	const board = await apiGet<PlayerContractBoard>(
		"/api/player-contracts",
		query
	);
	const pager = buttonVariants({ size: "sm", variant: "secondary" });
	return (
		<PageContainer className="max-w-7xl">
			<BackLink href="/workshop">Workshop</BackLink>
			<PageHeader
				actions={
					<>
						<Link
							className={buttonVariants({ variant: "secondary" })}
							href={"/workshop/contracts/mine" as Route}
						>
							My jobs
						</Link>
						<Link className={buttonVariants()} href="/workshop/contracts/new">
							<PlusIcon />
							Design a job
						</Link>
					</>
				}
				description="Jobs designed and paid for by players. Take one in game from the ConTracker, finish it in time and get paid from the author's escrow."
				title="Player Jobs"
			/>
			<div className="space-y-4">
				<BoardControls query={query} />
				{board.items.length === 0 ? (
					<Empty className="rounded-xl bg-muted/40">
						<EmptyHeader>
							<BriefcaseIcon className="mx-auto size-8 text-muted-foreground" />
							<EmptyTitle>No jobs</EmptyTitle>
							<EmptyDescription>
								Nothing matches right now. Design one and pay other players to
								complete it.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
						{board.items.map((job) => (
							<JobCard job={job} key={job.id} />
						))}
					</div>
				)}
				<div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
					<span>
						{formatNumber(board.total)} live job{board.total === 1 ? "" : "s"}
					</span>
					{board.pages > 1 ? (
						<div className="flex items-center gap-2">
							<Link
								aria-disabled={board.page <= 1}
								className={cn(
									pager,
									board.page <= 1 && "pointer-events-none opacity-50"
								)}
								href={pageHref(query, Math.max(1, board.page - 1))}
							>
								Previous
							</Link>
							<span>
								{board.page} / {board.pages}
							</span>
							<Link
								aria-disabled={board.page >= board.pages}
								className={cn(
									pager,
									board.page >= board.pages && "pointer-events-none opacity-50"
								)}
								href={pageHref(query, Math.min(board.pages, board.page + 1))}
							>
								Next
							</Link>
						</div>
					) : null}
				</div>
			</div>
		</PageContainer>
	);
}
