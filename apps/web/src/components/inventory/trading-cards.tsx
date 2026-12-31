"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	filterByWords,
	SEARCH_QUERY_MAX,
	searchWords,
} from "@hype/contracts/search-words";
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
import { useMutation, useQuery } from "@tanstack/react-query";
import { GiftIcon, HammerIcon } from "lucide-react";
import { useState } from "react";
import {
	ItemGrid,
	ItemGridSkeleton,
	ItemTile,
} from "@/components/items/item-tile";
import { ListSearchBox } from "@/components/items/picker/list-bar";
import { CollectorPanel } from "@/components/progression/collector-panel";
import { Highlight } from "@/components/site/highlight";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { useListUrl } from "@/components/site/list-url";
import { firstLoadError, QueryError } from "@/components/site/query-state";
import { CountStepper } from "@/components/steps/stepper";
import { api } from "@/lib/api-client";
import { sendAttempt, useAttemptKeys } from "@/lib/attempt-keys";
import { AutoCraftButton, useAutoCraft } from "./auto-craft";
import { CardArtTrigger, CardArtViewer } from "./card-art-viewer";
import { CardSetBadge } from "./card-set-badge";
import { CardSetReward } from "./card-set-reward";
import { INVENTORY_KEY, useActionError, useInvalidateInventory } from "./hooks";

import type { CardBaseView, CardSeries, CraftReward } from "./types";

/** What a card set search reads: the set's title and its cards' names. */
const seriesText = (s: CardSeries) =>
	[s.title, ...s.cards.map((c) => `${c.quality} ${plainText(c.name)}`)].join(
		" "
	);

/**
 * Under a Series 5 card (#904): the card it is based on, opening its art in
 * the viewer (#907; #1222: no "SFM edition" text).
 */
function SfmBaseChip({ base }: { base: CardBaseView }) {
	const name = plainText(base.name);
	const chip =
		"rounded-md border bg-muted/40 px-1.5 py-1 text-center text-[11px] text-muted-foreground leading-tight";
	if (!base.fullImage) {
		return <p className={chip}>Based on {name}</p>;
	}
	return (
		<CardArtTrigger
			className={`${chip} hover:bg-muted hover:text-foreground`}
			itemId={base.itemId}
			label={`Based on ${name}: view its art`}
		>
			Based on {name}
		</CardArtTrigger>
	);
}

/** What the shop does with the items of the set's next supply crates (#2038). */
function ResaleNote({ series }: { series: CardSeries }) {
	if (!series.craftable) {
		return null;
	}
	const sets = Math.min(...series.cards.map((card) => card.count));
	if (!series.crafted && sets < 2) {
		return null;
	}
	return (
		<p className="text-muted-foreground text-sm">
			{series.crafted
				? "Items from this crate can't be sold to the shop."
				: "Only items from the first crate can be sold to the shop."}
		</p>
	);
}

/**
 * cards.php + load_trading_cards.php + craft_set.php + reveal_item.php. The
 * words of `query` (`?q=`) keep the sets whose title or cards hold them.
 */
export function TradingCards({ query }: { query: string }) {
	const invalidate = useInvalidateInventory();
	const { update } = useListUrl();
	const [rewards, setRewards] = useState<CraftReward[] | null>(null);
	const [revealed, setRevealed] = useState<Set<number>>(new Set());

	const cardsQuery = useQuery({
		queryFn: () => api.get<{ series: CardSeries[] }>("/api/inventory/cards"),
		queryKey: [...INVENTORY_KEY, "cards"],
	});

	const craftKeys = useAttemptKeys();
	const craft = useMutation({
		mutationFn: (seriesId: number) =>
			sendAttempt(craftKeys, seriesId, (init) =>
				api.post<{ rewards: CraftReward[] }>(
					"/api/inventory/cards/craft",
					{ series: seriesId },
					init
				)
			),
		onError: useActionError(),
		onSuccess: (res) => {
			setRevealed(new Set());
			setRewards(res.rewards);
			invalidate();
		},
	});
	const auto = useAutoCraft();

	if (cardsQuery.isPending) {
		return <ItemGridSkeleton count={9} />;
	}
	// Only with nothing to show: the refresh after a craft may fail, and the
	// crate it opened is still to be seen.
	const failed = firstLoadError(cardsQuery);
	if (failed) {
		return (
			<QueryError
				error={failed}
				onRetry={() => cardsQuery.refetch()}
				title="Couldn't load your trading cards"
			/>
		);
	}
	const series = cardsQuery.data?.series ?? [];
	// A craft with the last cards leaves none: its rewards are still to be seen.
	if (!(rewards || series.some((s) => s.owned > 0))) {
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
		<CardArtViewer className="space-y-4" series={series} shown={shown}>
			<CollectorPanel
				kind="cards"
				sets={series.map((s) => ({ owned: s.owned, total: s.total }))}
			/>
			<div className="max-w-xl space-y-2">
				<ListSearchBox
					label="Search trading cards"
					max={SEARCH_QUERY_MAX}
					onChange={(q) => update({ q: q || null })}
					placeholder="Search by set or card name"
					remote
					value={query}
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
						<CardAction className="flex flex-wrap justify-end gap-2">
							<Button
								busy={craft.isPending || auto.isPending}
								disabled={!s.craftable}
								onClick={() => craft.mutate(s.id)}
							>
								<HammerIcon />
								Craft
							</Button>
							<AutoCraftButton
								auto={auto}
								disabled={craft.isPending}
								series={s}
							/>
						</CardAction>
					</CardHeader>
					<CardContent className="space-y-4">
						<CardSetReward cards={s.total} />
						<CardSetBadge crafted={s.crafted ?? 0} series={s.id} />
						<ResaleNote series={s} />
						<CountStepper
							label="Cards collected"
							max={s.total}
							value={s.owned}
						/>
						{/* Columns share the row: 112 px cards left a strip free on a phone. */}
						<ItemGrid className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]">
							{s.cards.map((card) => (
								<div
									className="flex min-w-0 flex-col gap-1.5"
									key={card.itemId}
								>
									{card.count > 0 && card.fullImage ? (
										<CardArtTrigger
											itemId={card.itemId}
											label={`${card.quality} ${plainText(card.name)}: view art`}
										>
											<ItemTile
												count={card.count}
												item={card}
												size="fill"
												tooltip={false}
											/>
										</CardArtTrigger>
									) : (
										// No art to open: a press shows how to get the card.
										<ItemTile
											count={card.count}
											item={card}
											missing={card.count === 0}
											size="fill"
										/>
									)}
									{card.base ? <SfmBaseChip base={card.base} /> : null}
									{card.designer ? (
										<p className="text-center text-[11px] text-muted-foreground leading-tight">
											Designed by {card.designer}
										</p>
									) : null}
								</div>
							))}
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
									className="flex size-28 items-center justify-center rounded-md border-2 border-dashed bg-muted/40 hover:bg-muted"
									key={r.slot}
									onClick={() =>
										setRevealed((prev) => new Set(prev).add(r.slot))
									}
									type="button"
								>
									<GiftIcon className="size-8 text-muted-foreground" />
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
		</CardArtViewer>
	);
}
