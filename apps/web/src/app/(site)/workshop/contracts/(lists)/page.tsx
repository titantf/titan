// Workshop contracts board: live contracts players designed and paid for (Workshop).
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
import { BriefcaseIcon, PlusIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { HandlerFact } from "@/components/merchants/handler-fact";
import { workshopFact } from "@/components/merchants/handler-facts";
import { BoardControls } from "@/components/player-contracts/board-controls";
import { JobBoard } from "@/components/player-contracts/job-board";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Contracts designed and paid for by Titan players. Take one in TF2 from the ConTracker, finish it in time and get paid from the author's escrow.",
	path: "/workshop/contracts",
	title: "Workshop contracts",
});

const NUMBER_RE = /^\d{1,7}$/;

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
	// An old `?page=N` link starts there; the next pages load in the browser.
	const { page: _page, ...filters } = query;
	const filtered = Object.keys(filters).some((key) => key !== "sort");
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd
				data={breadcrumbList([
					{ name: "Workshop", path: "/workshop" },
					{ name: "Workshop contracts", path: "/workshop/contracts" },
				])}
			/>
			<BackLink href="/workshop">Workshop</BackLink>
			<PageHeader
				actions={
					<>
						<Link
							className={buttonVariants({ variant: "secondary" })}
							href={"/workshop/contracts/mine" as Route}
						>
							My contracts
						</Link>
						<Link className={buttonVariants()} href="/workshop/contracts/new">
							<PlusIcon />
							Design a contract
						</Link>
					</>
				}
				description="Contracts designed and paid for by players. Take one in game from the ConTracker, finish it in time and get paid from the author's escrow."
				title="Workshop contracts"
			/>
			<HandlerFact fact={workshopFact(board, filtered)} topic="workshop" />
			<RememberedList
				choices="code class minRewardCents sort"
				name="player-contracts"
			>
				<div className="space-y-4">
					<BoardControls query={query} />
					{board.items.length === 0 ? (
						<Empty className="rounded-xl bg-muted/40">
							<EmptyHeader>
								<BriefcaseIcon className="mx-auto size-8 text-muted-foreground" />
								<EmptyTitle>No contracts</EmptyTitle>
								<EmptyDescription>
									Nothing matches right now. Design one and pay other players to
									complete it.
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<JobBoard first={board} query={filters} />
					)}
					{/* With all of them on the page, the list's own end says how many. */}
					{board.total > board.items.length ? (
						<p className="text-muted-foreground text-xs">
							<Num value={board.total} /> live contracts
						</p>
					) : null}
				</div>
			</RememberedList>
		</PageContainer>
	);
}
