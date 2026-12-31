"use client";

// Staff queue of player bounties: Pending, Live, Reported and Ended tabs with
// Approve, Reject and Take down (each asks for a reason, kept in the staff log).
import {
	PLAYER_CONTRACT_QUEUES,
	type PlayerContractQueue,
	playerContractBonusCents,
} from "@hype/contracts/player-contract-rules";
import type {
	PlayerContractQueueItem,
	PlayerContractQueuePage,
} from "@hype/contracts/player-contracts";
import { searchWords } from "@hype/contracts/search-words";
import {
	BOUNTY_QUEUE_SORTS,
	type BountyQueueSort,
} from "@hype/contracts/staff-list-options";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BriefcaseIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/admin/kit/surface";
import { CurrencyText } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { FilterChipLink } from "@/components/site/filter-chip";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { RelativeTime } from "@/components/site/relative-time";
import { useEndless } from "@/components/site/use-endless";
import { BOUNTY_QUEUE_PAGES } from "@/config/admin-tab-pages";
import { ApiError, api } from "@/lib/api-client";
import { listHref } from "@/lib/search-query";
import { toast } from "@/lib/toast";

import { rewardText, runLimitLabel, STATUS_LABEL } from "./format";
import { actionsOf, needsOtherStaff, type QueueAction } from "./queue-actions";
import { RewardChips } from "./reward-chips";
import { TaskText } from "./task-text";

/** The query cache name of the queue, whatever its tab and filters. */
const QUEUE_KEY = ["player-contracts", "admin-queue"] as const;

const ACTION: Record<
	QueueAction,
	{ done: string; label: string; title: string }
> = {
	approve: {
		done: "Approved",
		label: "Approve",
		title: "Approve this contract?",
	},
	reject: {
		done: "Rejected and refunded",
		label: "Reject",
		title: "Reject and refund pool and fee?",
	},
	takedown: {
		done: "Taken down",
		label: "Take down",
		title: "Take down: refund the unpaid escrow, keep the fee, close runs?",
	},
};

function ActionButton({ action, id }: { action: QueueAction; id: string }) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const run = useMutation({
		mutationFn: (reason: string) =>
			api.post(`/api/player-contracts/admin/${id}/${action}`, { reason }),
		onError: (error) =>
			toast.error(error instanceof ApiError ? error.message : "Request failed"),
		onSettled: () => {
			// Also after a refusal: other staff may have decided it first. The
			// rows live in the query cache, the tab counts on the page.
			queryClient.invalidateQueries({ queryKey: QUEUE_KEY });
			router.refresh();
		},
		onSuccess: () => {
			toast.success(ACTION[action].done);
		},
	});
	return (
		<ReasonDialog
			confirmLabel={ACTION[action].label}
			destructive={action !== "approve"}
			onConfirm={(reason) => run.mutateAsync(reason)}
			title={ACTION[action].title}
			trigger={
				<Button
					busy={run.isPending}
					size="sm"
					variant={action === "approve" ? "default" : "secondary"}
				/>
			}
		>
			{ACTION[action].label}
		</ReasonDialog>
	);
}

function Item({
	item,
	viewerSteamId,
}: {
	item: PlayerContractQueueItem;
	viewerSteamId: string | null;
}) {
	const actions = actionsOf(item, viewerSteamId);
	const bonusCents = playerContractBonusCents(item.tasks);
	return (
		<li className="space-y-2 rounded-xl bg-card p-4">
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div className="min-w-0">
					<Link
						className="font-semibold hover:underline"
						href={`/workshop/contracts/${item.id}` as Route}
					>
						<ColouredText text={item.name} />
					</Link>
					<p className="text-muted-foreground text-xs">
						by{" "}
						<Link
							className="hover:underline"
							href={`/u/${item.author.steamId}`}
						>
							{item.author.name}
						</Link>
						, posted <RelativeTime date={item.createdAt} />
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Badge variant="secondary">{STATUS_LABEL[item.status]}</Badge>
					{item.reports > 0 ? (
						<Badge variant="destructive">
							{item.reports} report{item.reports === 1 ? "" : "s"}
						</Badge>
					) : null}
					{actions.map((a) => (
						<ActionButton action={a} id={item.id} key={a} />
					))}
				</div>
			</div>
			{needsOtherStaff(item, viewerSteamId) ? (
				<p className="text-muted-foreground text-sm">
					This is your own contract. Another staff member has to approve it.
				</p>
			) : null}
			{item.description ? <p className="text-sm">{item.description}</p> : null}
			<ul className="space-y-1">
				{item.tasks.map((t) => (
					<li
						className="rounded-md bg-muted/50 px-2.5 py-1.5 text-sm"
						key={t.name}
					>
						<TaskText task={t} />
					</li>
				))}
			</ul>
			<RewardChips rewards={item.itemRewards} />
			<p className="text-muted-foreground text-xs">
				<CurrencyText>{rewardText(item)}</CurrencyText>
				{bonusCents > 0 ? (
					<>
						{" "}
						and up to <Credits cents={bonusCents} /> in bonuses
					</>
				) : null}{" "}
				x {item.slots}, {runLimitLabel(item.runLimitHours)} per run,{" "}
				{item.completions} paid. Escrow{" "}
				<Credits cents={item.ledger.escrowCents} />, fee{" "}
				<Credits cents={item.ledger.feeCents} />, refunded{" "}
				<Credits cents={item.ledger.refundedCents} />
				{item.ledger.itemsHeld + item.ledger.itemsReturned > 0
					? `, ${item.ledger.itemsHeld} items held, ${item.ledger.itemsReturned} returned`
					: ""}
				.{item.review ? ` ${item.review.reviewer}: ${item.review.reason}` : ""}
			</p>
		</li>
	);
}

export function PlayerContractQueueView({
	data,
	q,
	sort,
	tab,
	viewerSteamId,
}: {
	data: PlayerContractQueuePage;
	/** The search, trimmed; empty when not searching. */
	q: string;
	sort: BountyQueueSort;
	tab: PlayerContractQueue;
	/** Nobody can approve a contract of their own. */
	viewerSteamId: string | null;
}) {
	const query = searchWords(q).length > 0 ? q : "";
	const { items, lastPage, list } = useEndless<
		PlayerContractQueueItem,
		PlayerContractQueuePage
	>({
		first: data,
		key: (item) => item.id,
		path: "/api/player-contracts/admin/queue",
		query: { q, sort, tab },
		queryKey: QUEUE_KEY,
	});
	// Search and order stay when the tab changes.
	const hrefOf = (to: PlayerContractQueue, page?: number): string =>
		listHref(BOUNTY_QUEUE_PAGES[to].path, {
			page,
			q: query,
			sort: sort === "queue" ? undefined : sort,
		});
	return (
		<div className="space-y-4">
			<nav aria-label="Queue" className="flex flex-wrap gap-1.5">
				{PLAYER_CONTRACT_QUEUES.map((t) => (
					<FilterChipLink active={t === tab} href={hrefOf(t)} key={t}>
						{BOUNTY_QUEUE_PAGES[t].label}{" "}
						<span className="text-xs tabular-nums">{data.counts[t]}</span>
					</FilterChipLink>
				))}
			</nav>
			<div className="space-y-2">
				<ListToolbar
					search={
						<ListSearch
							label="Search bounties"
							placeholder="Name, text, author or SteamID"
						/>
					}
				>
					<ListSort
						defaultValue="queue"
						options={BOUNTY_QUEUE_SORTS}
						value={sort}
					/>
				</ListToolbar>
				<SearchSummary
					clearHref={BOUNTY_QUEUE_PAGES[tab].path}
					count={data.total}
					noun={["bounty", "bounties"]}
					query={query}
				/>
			</div>
			{query && items.length === 0 ? (
				<NoMatches
					clearHref={BOUNTY_QUEUE_PAGES[tab].path}
					query={query}
					what="bounties"
				/>
			) : null}
			{!query && items.length === 0 ? (
				<EmptyState
					icon={BriefcaseIcon}
					title={`No ${BOUNTY_QUEUE_PAGES[tab].label.toLowerCase()} bounties`}
				/>
			) : null}
			{items.length > 0 ? (
				<ul className="space-y-3">
					{items.map((item) => (
						<Item item={item} key={item.id} viewerSteamId={viewerSteamId} />
					))}
				</ul>
			) : null}
			<InfiniteEnd
				count={items.length}
				nextHref={
					lastPage && lastPage.page < lastPage.pages
						? hrefOf(tab, lastPage.page + 1)
						: undefined
				}
				noun="bounties"
				query={list}
				skeletonClassName="h-40 rounded-xl"
			/>
		</div>
	);
}
