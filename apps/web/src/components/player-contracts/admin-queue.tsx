"use client";

// Staff queue of player jobs: Pending, Live, Reported and Ended tabs with
// Approve, Reject and Take down (each asks for a reason, kept in the staff log).
import type { PlayerContractQueue } from "@hype/contracts/player-contract-rules";
import { PLAYER_CONTRACT_QUEUES } from "@hype/contracts/player-contract-rules";
import type {
	PlayerContractQueueItem,
	PlayerContractQueuePage,
} from "@hype/contracts/player-contracts";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { RelativeTime } from "@/components/site/relative-time";
import { ApiError, api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";

import { dollars, runLimitLabel, STATUS_LABEL, taskSentence } from "./format";

const TAB_LABEL: Record<PlayerContractQueue, string> = {
	ended: "Ended",
	live: "Live",
	pending: "Pending",
	reported: "Reported",
};

type Action = "approve" | "reject" | "takedown";

const ACTION: Record<Action, { done: string; label: string; title: string }> = {
	approve: { done: "Approved", label: "Approve", title: "Approve this job?" },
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
	const unsettled = item.status === "ended" && item.ledger.escrowCents > 0;
	return item.status === "live" || unsettled ? ["takedown"] : [];
}

function Item({ item }: { item: PlayerContractQueueItem }) {
	const actions = actionsOf(item);
	return (
		<li className="bg-card space-y-2 rounded-xl p-4">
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
						className="bg-muted/50 rounded-md px-2.5 py-1.5 text-sm"
						key={t.name}
					>
						{taskSentence(t)}
					</li>
				))}
			</ul>
			<p className="text-muted-foreground text-xs">
				{dollars(item.rewardCents)} x {item.slots},{" "}
				{runLimitLabel(item.runLimitHours)} per run, {item.completions} paid.
				Escrow {formatCredits(item.ledger.escrowCents)}, fee{" "}
				{formatCredits(item.ledger.feeCents)}, refunded{" "}
				{formatCredits(item.ledger.refundedCents)}.
				{item.review ? ` ${item.review.reviewer}: ${item.review.reason}` : ""}
			</p>
		</li>
	);
}

export function PlayerContractQueueView({
	data,
	tab,
}: {
	data: PlayerContractQueuePage;
	tab: PlayerContractQueue;
}) {
	return (
		<div className="space-y-4">
			<nav
				aria-label="Queue"
				className="bg-muted/60 flex flex-wrap gap-1 rounded-lg p-1"
			>
				{PLAYER_CONTRACT_QUEUES.map((t) => (
					<Link
						aria-current={t === tab ? "page" : undefined}
						className={
							t === tab
								? "bg-background rounded-md px-3 py-1.5 text-sm font-medium shadow-sm"
								: "text-muted-foreground hover:text-foreground rounded-md px-3 py-1.5 text-sm"
						}
						href={`/admin/progression/player-contracts?tab=${t}` as Route}
						key={t}
					>
						{TAB_LABEL[t]} {data.counts[t]}
					</Link>
				))}
			</nav>
			{data.items.length === 0 ? (
				<p className="bg-muted/40 text-muted-foreground rounded-xl p-6 text-center text-sm">
					Nothing here.
				</p>
			) : (
				<ul className="space-y-3">
					{data.items.map((item) => (
						<Item item={item} key={item.id} />
					))}
				</ul>
			)}
			{data.pages > 1 ? (
				<div className="text-muted-foreground flex items-center gap-3 text-xs">
					{data.page > 1 ? (
						<Link
							className="hover:text-foreground"
							href={
								`/admin/progression/player-contracts?tab=${tab}&page=${data.page - 1}` as Route
							}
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
							href={
								`/admin/progression/player-contracts?tab=${tab}&page=${data.page + 1}` as Route
							}
						>
							Next
						</Link>
					) : null}
				</div>
			) : null}
		</div>
	);
}
