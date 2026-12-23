"use client";

// Staff queue of player bounties: Pending, Live, Reported and Ended tabs with
// Approve, Reject and Take down (each asks for a reason, kept in the staff log).
import {
	PLAYER_CONTRACT_QUEUES,
	type PlayerContractQueue,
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
import { useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Credits } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { RelativeTime } from "@/components/site/relative-time";
import { ApiError, api } from "@/lib/api-client";
import { listHref } from "@/lib/search-query";
import { toast } from "@/lib/toast";

import {
	rewardText,
	runLimitLabel,
	STATUS_LABEL,
	taskSentence,
} from "./format";
import { RewardChips } from "./reward-chips";

const TAB_LABEL: Record<PlayerContractQueue, string> = {
	ended: "Ended",
	live: "Live",
	pending: "Pending",
	reported: "Reported",
};

type Action = "approve" | "reject" | "takedown";

const ACTION: Record<Action, { done: string; label: string; title: string }> = {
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

function ActionButton({ action, id }: { action: Action; id: string }) {
	const router = useRouter();
	const run = useMutation({
		mutationFn: (reason: string) =>
			api.post(`/api/player-contracts/admin/${id}/${action}`, { reason }),
		onError: (error) =>
			toast.error(error instanceof ApiError ? error.message : "Request failed"),
		onSuccess: () => {
			toast.success(ACTION[action].done);
			router.refresh();
		},
	});
	return (
		<ReasonDialog
			confirmLabel={ACTION[action].label}
			destructive={action !== "approve"}
			onConfirm={(reason) => run.mutate(reason)}
			title={ACTION[action].title}
			trigger={
				<Button
					disabled={run.isPending}
					size="sm"
					variant={action === "approve" ? "default" : "secondary"}
				/>
			}
		>
			{ACTION[action].label}
		</ReasonDialog>
	);
}

function actionsOf(item: PlayerContractQueueItem): Action[] {
	if (item.status === "pending") {
		return ["approve", "reject"];
	}
	const unsettled =
		item.status === "ended" &&
		(item.ledger.escrowCents > 0 || item.ledger.itemsHeld > 0);
	return item.status === "live" || unsettled ? ["takedown"] : [];
}

function Item({ item }: { item: PlayerContractQueueItem }) {
	const actions = actionsOf(item);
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
			{item.description ? <p className="text-sm">{item.description}</p> : null}
			<ul className="space-y-1">
				{item.tasks.map((t) => (
					<li
						className="rounded-md bg-muted/50 px-2.5 py-1.5 text-sm"
						key={t.name}
					>
						{taskSentence(t)}
					</li>
				))}
			</ul>
			<RewardChips rewards={item.itemRewards} />
			<p className="text-muted-foreground text-xs">
				{rewardText(item)} x {item.slots}, {runLimitLabel(item.runLimitHours)}{" "}
				per run, {item.completions} paid. Escrow{" "}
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

const PATH = "/admin/progression/player-contracts";

export function PlayerContractQueueView({
	data,
	q,
	sort,
	tab,
}: {
	data: PlayerContractQueuePage;
	/** The search, trimmed; empty when not searching. */
	q: string;
	sort: BountyQueueSort;
	tab: PlayerContractQueue;
}) {
	const query = searchWords(q).length > 0 ? q : "";
	// Search and order stay when the tab or page changes.
	const hrefOf = (to: PlayerContractQueue, page?: number) =>
		listHref(PATH, {
			page,
			q: query,
			sort: sort === "queue" ? undefined : sort,
			tab: to,
		}) as Route;
	return (
		<div className="space-y-4">
			<nav
				aria-label="Queue"
				className="flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1"
			>
				{PLAYER_CONTRACT_QUEUES.map((t) => (
					<Link
						aria-current={t === tab ? "page" : undefined}
						className={
							t === tab
								? "rounded-md bg-background px-3 py-1.5 font-medium text-sm shadow-sm"
								: "rounded-md px-3 py-1.5 text-muted-foreground text-sm hover:text-foreground"
						}
						href={hrefOf(t)}
						key={t}
					>
						{TAB_LABEL[t]} {data.counts[t]}
					</Link>
				))}
			</nav>
			<div className="space-y-2">
				<ListToolbar
					search={
						<ListSearch
							hidden={{ tab }}
							label="Search bounties"
							placeholder="Search by name, text, author or SteamID"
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
					clearHref={listHref(PATH, { tab })}
					count={data.total}
					noun={["bounty", "bounties"]}
					query={query}
				/>
			</div>
			{query && data.items.length === 0 ? (
				<NoMatches
					clearHref={listHref(PATH, { tab })}
					query={query}
					what="bounties"
				/>
			) : null}
			{!query && data.items.length === 0 ? (
				<p className="rounded-xl bg-muted/40 p-6 text-center text-muted-foreground text-sm">
					Nothing here.
				</p>
			) : null}
			{data.items.length > 0 ? (
				<ul className="space-y-3">
					{data.items.map((item) => (
						<Item item={item} key={item.id} />
					))}
				</ul>
			) : null}
			{data.pages > 1 ? (
				<div className="flex items-center gap-3 text-muted-foreground text-xs">
					{data.page > 1 ? (
						<Link
							className="hover:text-foreground"
							href={hrefOf(tab, data.page - 1)}
						>
							Previous
						</Link>
					) : null}
					<span>
						Page {data.page} of {data.pages}
					</span>
					{data.page < data.pages ? (
						<Link
							className="hover:text-foreground"
							href={hrefOf(tab, data.page + 1)}
						>
							Next
						</Link>
					) : null}
				</div>
			) : null}
		</div>
	);
}
