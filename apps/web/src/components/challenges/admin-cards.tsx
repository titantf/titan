"use client";

// Staff list of the challenge cards players made (#111): open and removed,
// remove one with a reason.
import type {
	CardAdminItem,
	CardAdminList,
	CardAdminTab,
} from "@hype/contracts/challenge-cards";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { LayersIcon } from "lucide-react";

import { FilterBar, FilterChips } from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { toastError } from "@/components/commerce/use-api-error";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

const DEFAULTS = { status: "open" };
const TABS = [
	{ label: "Open", value: "open" },
	{ label: "Removed", value: "removed" },
] as const satisfies readonly { label: string; value: CardAdminTab }[];
const CARDS_KEY = ["admin", "challenge-cards"] as const;

function RemoveButton({ card }: { card: CardAdminItem }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const remove = useMutation({
		mutationFn: (reason: string) =>
			api.post(
				`/api/challenge-cards/admin/${card.id}/remove`,
				{ reason },
				{ idempotencyKey: attempt.keyFor(reason) }
			),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: CARDS_KEY });
		},
		onSuccess: () => {
			attempt.reset();
			changeLists<CardAdminItem>(
				queryClient,
				[...CARDS_KEY, "open"],
				({ id }) => id === card.id,
				() => null
			);
			toast.success("Card removed.");
		},
	});
	return (
		<ReasonDialog
			confirmLabel="Remove card"
			description="The card leaves the game for everyone, and players on it stop counting. This can't be undone."
			destructive
			onConfirm={(reason) => remove.mutateAsync(reason)}
			title="Remove this card?"
			trigger={<Button busy={remove.isPending} size="sm" variant="secondary" />}
		>
			Remove
		</ReasonDialog>
	);
}

function Card({ card }: { card: CardAdminItem }) {
	return (
		<li>
			<Panel className="flex flex-wrap items-start justify-between gap-4">
				<div className="min-w-0 space-y-3">
					<div>
						<p className="break-words font-medium">{card.name}</p>
						<p className="text-sm">
							{card.objective}: {card.goal.toLocaleString("en-US")}
						</p>
					</div>
					<Person
						avatar={card.author.avatar}
						name={card.author.name}
						steamId={card.author.steamId}
						sub="Maker"
					/>
					<p className="text-muted-foreground text-xs">
						Made <RelativeTime date={card.createdAt} />. Started by {card.plays}
						, finished by {card.completions}
						{card.ratings > 0
							? `, rated ${card.rating.toFixed(1)} of 5 (${card.ratings})`
							: ""}
						.
					</p>
					{card.removedAt ? (
						<p className="break-words text-muted-foreground text-xs">
							Removed <RelativeTime date={card.removedAt} />:{" "}
							{card.removedReason}
						</p>
					) : null}
				</div>
				{card.status === "open" ? <RemoveButton card={card} /> : null}
			</Panel>
		</li>
	);
}

export function CardAdminCards() {
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const tab: CardAdminTab = filters.status === "removed" ? "removed" : "open";
	const query = useInfiniteQuery({
		getNextPageParam: (last: CardAdminList) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		// The cards stay while the tab changes, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<CardAdminList>("/api/challenge-cards/admin", {
				cursor: pageParam,
				tab,
			}),
		queryKey: [...CARDS_KEY, tab],
	});
	const cards = query.data?.pages.flatMap((page) => page.items) ?? [];
	return (
		<div className="space-y-4">
			<FilterBar>
				<FilterChips<CardAdminTab>
					label="Cards"
					onChange={(status) => setFilters({ status })}
					options={TABS}
					value={tab}
				/>
			</FilterBar>
			<QueryState
				empty={
					<EmptyState
						icon={LayersIcon}
						title={tab === "open" ? "No open cards" : "No removed cards"}
					/>
				}
				error={firstLoadError(query)}
				isEmpty={cards.length === 0}
				loading={
					query.isPending || (query.isPlaceholderData && cards.length === 0)
				}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-28" count={3} />}
			>
				<ul className="grid grid-cols-1 gap-3">
					{cards.map((card) => (
						<Card card={card} key={card.id} />
					))}
				</ul>
				<InfiniteEnd
					count={cards.length}
					noun="cards"
					query={query}
					skeletonClassName="h-28 rounded-xl"
				/>
			</QueryState>
		</div>
	);
}
