"use client";

// Staff list of sponsored quests: Pending, Live and Ended tabs with Approve,
// Reject and Take down (each asks for a reason, kept in the staff log).
import { searchWords } from "@hype/contracts/search-words";
import {
	SPONSORED_QUEST_QUEUES,
	type SponsoredQuestQueue,
	type SponsoredQuestQueuePage,
	type SponsoredQuestSummary,
} from "@hype/contracts/sponsored-quests";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { HeartHandshakeIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@/components/admin/kit/surface";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { FilterChipLink } from "@/components/site/filter-chip";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { useEndless } from "@/components/site/use-endless";
import { SPONSORED_QUEST_PAGES } from "@/config/admin-tab-pages";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { errorMessage } from "@/lib/error-message";
import { listHref } from "@/lib/search-query";
import { toast } from "@/lib/toast";

import { QuestFacts, STATUS_LABEL } from "./quest-facts";

/** The query cache name of the list, whatever its tab and search. */
const QUEUE_KEY = ["sponsored-quests", "admin-queue"] as const;

type Action = "approve" | "reject" | "takedown";

const ACTION: Record<Action, { done: string; label: string; title: string }> = {
	approve: {
		done: "Approved",
		label: "Approve",
		title: "Approve this quest? Players can get it at once.",
	},
	reject: {
		done: "Rejected and refunded",
		label: "Reject",
		title: "Reject this quest and give all credits back?",
	},
	takedown: {
		done: "Taken down",
		label: "Take down",
		title: "Take it away from players and give back all that is not paid?",
	},
};

function ActionButton({ action, id }: { action: Action; id: string }) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const attempt = useAttemptKey();
	const run = useMutation({
		mutationFn: (reason: string) =>
			api.post(
				`/api/sponsored-quests/admin/${id}/${action}`,
				{ reason },
				{ idempotencyKey: attempt.keyFor({ reason }) }
			),
		onError: (error) => {
			attempt.settle(error);
			toast.error(errorMessage(error));
		},
		onSettled: () => {
			// Also after a refusal: other staff may have decided it first. The
			// rows live in the query cache, the tab counts on the page.
			queryClient.invalidateQueries({ queryKey: QUEUE_KEY });
			router.refresh();
		},
		onSuccess: () => {
			attempt.reset();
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

function actionsOf(quest: SponsoredQuestSummary): Action[] {
	if (quest.status === "pending") {
		return ["approve", "reject"];
	}
	// A closed one can still be with players who may finish it.
	return quest.escrowCents > 0 ? ["takedown"] : [];
}

function Item({ quest }: { quest: SponsoredQuestSummary }) {
	return (
		<li className="space-y-3 rounded-xl bg-card p-4">
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div className="min-w-0">
					<h2 className="break-words font-semibold">{quest.description}</h2>
					<p className="text-muted-foreground text-xs">
						Shown as sponsored by{" "}
						<Link
							className="hover:underline"
							href={quest.sponsor.href as Route}
						>
							{quest.sponsor.name}
						</Link>
						. Paid by{" "}
						<Link
							className="hover:underline"
							href={`/u/${quest.player.steamId}`}
						>
							{quest.player.name}
						</Link>
						.
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Badge variant="secondary">{STATUS_LABEL[quest.status]}</Badge>
					{actionsOf(quest).map((action) => (
						<ActionButton action={action} id={quest.id} key={action} />
					))}
				</div>
			</div>
			<QuestFacts quest={quest} />
		</li>
	);
}

export function SponsoredQuestQueueView({
	data,
	q,
	tab,
}: {
	data: SponsoredQuestQueuePage;
	/** The search, trimmed; empty when not searching. */
	q: string;
	tab: SponsoredQuestQueue;
}) {
	const query = searchWords(q).length > 0 ? q : "";
	const { items, lastPage, list } = useEndless<
		SponsoredQuestSummary,
		SponsoredQuestQueuePage
	>({
		first: data,
		key: (quest) => quest.id,
		path: "/api/sponsored-quests/admin/queue",
		query: { q, tab },
		queryKey: QUEUE_KEY,
	});
	// The search stays when the tab changes.
	const hrefOf = (to: SponsoredQuestQueue, page?: number): string =>
		listHref(SPONSORED_QUEST_PAGES[to].path, { page, q: query });
	return (
		<div className="space-y-4">
			<nav aria-label="Queue" className="flex flex-wrap gap-1.5">
				{SPONSORED_QUEST_QUEUES.map((t) => (
					<FilterChipLink active={t === tab} href={hrefOf(t)} key={t}>
						{SPONSORED_QUEST_PAGES[t].label}{" "}
						<span className="text-xs tabular-nums">{data.counts[t]}</span>
					</FilterChipLink>
				))}
			</nav>
			<div className="space-y-2">
				<ListToolbar
					search={
						<ListSearch
							label="Search sponsored quests"
							placeholder="Text, server, player or SteamID"
						/>
					}
				/>
				<SearchSummary
					clearHref={SPONSORED_QUEST_PAGES[tab].path}
					count={data.total}
					noun={["quest", "quests"]}
					query={query}
				/>
			</div>
			{query && items.length === 0 ? (
				<NoMatches
					clearHref={SPONSORED_QUEST_PAGES[tab].path}
					query={query}
					what="quests"
				/>
			) : null}
			{!query && items.length === 0 ? (
				<EmptyState
					icon={HeartHandshakeIcon}
					title={`No ${SPONSORED_QUEST_PAGES[tab].label.toLowerCase()} quests`}
				/>
			) : null}
			{items.length > 0 ? (
				<ul className="space-y-3">
					{items.map((quest) => (
						<Item key={quest.id} quest={quest} />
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
				noun="quests"
				query={list}
				skeletonClassName="h-40 rounded-xl"
			/>
		</div>
	);
}
