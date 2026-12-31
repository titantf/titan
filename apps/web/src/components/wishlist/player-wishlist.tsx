"use client";

// Another player's wishlist (#4987): what they want, and how the viewer can
// get it to them.
import type { PlayerWishlist as PlayerWishes } from "@hype/contracts/wishlist";
import {
	Empty,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useQuery } from "@tanstack/react-query";
import { HeartIcon } from "lucide-react";
import { useState } from "react";

import { PlayerPicture } from "@/components/player/player-picture";
import { FilterChip } from "@/components/site/filter-chip";
import { QueryError } from "@/components/site/query-state";
import { HiddenTab } from "@/components/social/hidden-tab";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { ApiError, api } from "@/lib/api-client";

import { WISHLIST_KEY } from "./use-wishlist";
import { WishHeading, WishSkeleton } from "./wish-frame";
import {
	filterCounts,
	giveLine,
	ofPlayer,
	type PlayerWish,
	underFilter,
	WISH_FILTER_LABELS,
	type WishFilter,
	type WishPlayer,
} from "./wish-list";
import { BookChip, SaleChip, SpareChip, WishEntry } from "./wish-parts";
import { WishWays } from "./wish-ways";
import { type WishAct, WishWindows } from "./wish-windows";

/** The player does not show their list to the viewer: nothing to try again. */
const isRefusal = (error: unknown): error is ApiError =>
	error instanceof ApiError && (error.status === 403 || error.status === 404);

function Filters({
	items,
	onPick,
	picked,
}: {
	items: readonly PlayerWish[];
	onPick: (filter: WishFilter) => void;
	picked: WishFilter;
}) {
	const counts = filterCounts(items);
	return counts.length > 1 ? (
		<div className="-mx-4 -mt-1 mb-3 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
			{counts.map(({ count, filter }) => (
				<FilterChip
					count={count}
					key={filter}
					onClick={() => onPick(filter)}
					pressed={filter === picked}
				>
					{WISH_FILTER_LABELS[filter]}
				</FilterChip>
			))}
		</div>
	) : null;
}

function WishRows({
	items,
	onAct,
	steamId,
}: {
	items: readonly PlayerWish[];
	onAct: (act: WishAct) => void;
	/** Whose list it is: the filter is kept for the way back to it (#5610). */
	steamId: string;
}) {
	const [{ picked }, setView] = useSessionDraft<{ picked: WishFilter }>(
		`titan:wish-filter:${steamId}`,
		{ picked: "all" }
	);
	// The last item of a filter can be given away: then everything shows.
	const filter = items.some((wish) => underFilter(wish, picked))
		? picked
		: "all";
	return (
		<>
			<Filters
				items={items}
				onPick={(next) => setView({ picked: next })}
				picked={filter}
			/>
			<ol
				aria-label="Wishlist, most wanted first"
				className="grid grid-cols-1 gap-2"
			>
				{items.map((wish, i) =>
					underFilter(wish, filter) ? (
						<WishEntry
							actions={<WishWays onAct={onAct} wish={wish} />}
							chips={
								<>
									<SaleChip shop={wish.shop} />
									{wish.mine ? <SpareChip spare={wish.mine.spare} /> : null}
									{wish.fillsBook ? (
										<BookChip>For the collection book</BookChip>
									) : null}
								</>
							}
							key={wish.item.id}
							place={i + 1}
							wish={wish}
						/>
					) : null
				)}
			</ol>
		</>
	);
}

export function PlayerWishlist({
	avatar,
	name,
	steamId,
}: Omit<WishPlayer, "id">) {
	const [act, setAct] = useState<WishAct | null>(null);
	const { data, error, refetch } = useQuery({
		queryFn: () =>
			api.get<PlayerWishes>(`/api/commerce/wishlist/players/${steamId}`),
		queryKey: [...WISHLIST_KEY, "player", steamId],
	});
	if (isRefusal(error)) {
		return <HiddenTab message={error.message} />;
	}
	if (!data) {
		return error ? (
			<QueryError
				error={error}
				onRetry={refetch}
				title="Couldn't load this wishlist"
			/>
		) : (
			<WishSkeleton />
		);
	}
	const { items, playerId } = data;
	const line = giveLine(items);
	const player = { avatar, id: playerId, name, steamId };
	return (
		<section className="space-y-4">
			<WishHeading
				line={
					items.length > 0 ? (
						<>
							{line.strong ? (
								<strong className="font-semibold text-success">
									{line.strong}{" "}
								</strong>
							) : null}
							{line.rest}
						</>
					) : null
				}
				picture={<PlayerPicture className="size-12" player={player} />}
				title={ofPlayer(name, "wishlist")}
			/>
			{items.length > 0 ? (
				<WishRows items={items} onAct={setAct} steamId={steamId} />
			) : (
				<Empty className="rounded-xl bg-tint py-10">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<HeartIcon />
						</EmptyMedia>
						<EmptyTitle>{name} has nothing on the list right now</EmptyTitle>
					</EmptyHeader>
				</Empty>
			)}
			<WishWindows act={act} onAct={setAct} player={player} />
		</section>
	);
}
