"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { filterByWords, searchWords } from "@hype/contracts/search-words";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Progress } from "@hype/ui/components/progress";
import { useMutation, useQuery } from "@tanstack/react-query";
import { GiftIcon, HammerIcon } from "lucide-react";
import { useState } from "react";
import { CollectorPanel } from "@/components/progression/collector-panel";
import { Highlight } from "@/components/site/highlight";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { INVENTORY_KEY, toastError, useInvalidateInventory } from "./hooks";

import { ItemGrid, ItemGridSkeleton, ItemTile } from "./item-tile";
import type { CardSeries, CraftReward } from "./types";

/** What a card set search reads: the set's title and its cards' names. */
const seriesText = (s: CardSeries) =>
	[s.title, ...s.cards.map((c) => `${c.quality} ${plainText(c.name)}`)].join(
		" "
	);

/**
 * cards.php + load_trading_cards.php + craft_set.php + reveal_item.php. The
 * words of `query` (`?q=`) keep the sets whose title or cards hold them.
 */
export function TradingCards({ query }: { query: string }) {
	const invalidate = useInvalidateInventory();
	const [rewards, setRewards] = useState<CraftReward[] | null>(null);
	const [revealed, setRevealed] = useState<Set<number>>(new Set());

	const cardsQuery = useQuery({
		queryFn: () => api.get<{ series: CardSeries[] }>("/api/inventory/cards"),
		queryKey: [...INVENTORY_KEY, "cards"],
	});

	const craft = useMutation({
		mutationFn: (seriesId: number) =>
			api.post<{ rewards: CraftReward[] }>("/api/inventory/cards/craft", {
				series: seriesId,
			}),
		onError: toastError,
		onSuccess: async (res) => {
			setRevealed(new Set());
			setRewards(res.rewards);
			await invalidate();
		},
	});

	if (cardsQuery.isPending) {
		return <ItemGridSkeleton count={9} />;
	}
	if (cardsQuery.error) {
		return (
			<QueryError
				error={cardsQuery.error}
				onRetry={() => cardsQuery.refetch()}
				title="Couldn't load your trading cards"
			/>
		);
	}
	const series = cardsQuery.data?.series ?? [];
	if (!series.some((s) => s.owned > 0)) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyTitle>You do not have any trading cards.</EmptyTitle>
					<EmptyDescription>
						Cards come from supply drops, supply chests, playing, or trading.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	const words = searchWords(query);
	const shown = filterByWords(series, query, seriesText);
	return (
		<div className="space-y-4">
			<CollectorPanel
				kind="cards"
				sets={series.map((s) => ({ owned: s.owned, total: s.total }))}
			/>
			<div className="max-w-xl space-y-2">
				<ListSearch
					label="Search trading cards"
					placeholder="Search by set or card name"
				/>
				<SearchSummary
					clearHref="/inventory/cards"
					count={shown.length}
					noun={["card set", "card sets"]}
					query={words.length > 0 ? query : ""}
				/>
			</div>
			{shown.length === 0 ? (
				<NoMatches
					clearHref="/inventory/cards"
					query={query}
					what="card sets"
				/>
			) : null}
			{shown.map((s) => (
				<Card key={s.id}>
					<CardHeader>
						<CardTitle>
							<Highlight text={s.title} words={words} />
						</CardTitle>
						<CardDescription>
							{s.owned}/{s.total} collected
						</CardDescription>
						<CardAction>
							<Button
								disabled={!s.craftable || craft.isPending}
								onClick={() => craft.mutate(s.id)}
							>
								<HammerIcon />
								Craft
							</Button>
						</CardAction>
					</CardHeader>
					<CardContent className="space-y-4">
						<Progress
							aria-label="Cards collected"
							value={s.total ? (s.owned / s.total) * 100 : 0}
						/>
						<ItemGrid>
							{s.cards.map((card) =>
								card.count > 0 ? (
									<a
										href={card.fullImage}
										key={card.itemId}
										rel="noopener"
										target="_blank"
										title={`${card.quality} ${plainText(card.name)}, by 45 ▲`}
									>
										<ItemTile
											count={card.count}
											item={card}
											size="lg"
											tooltip={false}
										/>
									</a>
								) : (
									<ItemTile
										item={card}
										key={card.itemId}
										missing
										size="lg"
										tooltip={false}
									/>
								)
							)}
						</ItemGrid>
					</CardContent>
				</Card>
			))}

			<Dialog
				onOpenChange={(open) => (open ? null : setRewards(null))}
				open={Boolean(rewards)}
			>
				<DialogContent className="sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>Supply Crate</DialogTitle>
						<DialogDescription>
							Click to reveal what you have received!
						</DialogDescription>
					</DialogHeader>
					<ItemGrid className="justify-center">
						{rewards?.map((r) =>
							revealed.has(r.slot) ? (
								<ItemTile
									count={r.quantity}
									item={r.item}
									key={r.slot}
									size="lg"
								/>
							) : (
								<button
									aria-label={`Mystery Item ${r.slot}`}
									className="bg-muted/40 hover:bg-muted flex size-28 items-center justify-center rounded-md border-2 border-dashed"
									key={r.slot}
									onClick={() =>
										setRevealed((prev) => new Set(prev).add(r.slot))
									}
									type="button"
								>
									<GiftIcon className="text-muted-foreground size-8" />
								</button>
							)
						)}
					</ItemGrid>
					{rewards && revealed.size < rewards.length ? (
						<Button
							onClick={() => setRevealed(new Set(rewards.map((r) => r.slot)))}
							variant="outline"
						>
							Reveal all
						</Button>
					) : null}
					<Badge className="mx-auto" variant="outline">
						All rewards were added to your inventory
					</Badge>
				</DialogContent>
			</Dialog>
		</div>
	);
}
