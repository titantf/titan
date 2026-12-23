"use client";

// The Trades tab of a profile (#1374): the player's open Outpost trades
// (titan trade posts and TF2 trades, in the Outpost's own cards), their items
// for sale on the Market and their latest Market trades. The Market part and
// the privacy check come from /profiles/:steamId/trades; the Outpost rows are
// the Outpost's public lists filtered to the player, read once that answered,
// so a private inventory hides them too. Everything is cached by React Query:
// Back and Forward show the tab as it was.

import type { CursorPage } from "@hype/contracts/pagination";
import type { ProfileTrades as Trades } from "@hype/contracts/profile-trades";
import type { Listing } from "@hype/contracts/tf2-trading";
import { TF2_TRADING_API_PATH } from "@hype/contracts/tf2-trading/path";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRightIcon, LockIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { PostCard } from "@/components/market/posts/post-card";
import { POSTS_KEY, type TradePostPage } from "@/components/market/posts/types";
import { QueryError, SkeletonList } from "@/components/site/query-state";
import { mergeByBump } from "@/components/tf2/outpost/outpost-titan";
import { TradeRow } from "@/components/tf2/outpost/trade-row";
import { useBookmarks } from "@/components/tf2/outpost/use-bookmarks";
import { TRADES_KEY } from "@/components/tf2/outpost/use-trades";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";

import { OwnTradeButtons } from "./own-trade-buttons";
import { ForSale, RecentTrades, TradesSection } from "./profile-trades-market";

/** Titan trade posts read for the tab (the board's largest page is 30). */
const TITAN_POSTS = 20;

type OutpostRow = ReturnType<typeof mergeByBump>[number];

/** The player's open trades of both kinds, last bumped first. */
function useOutpostTrades(steamId: string, ownerId: string | null) {
	const tf2 = useQuery({
		enabled: Boolean(ownerId),
		queryFn: () =>
			api.get<CursorPage<Listing>>(`${TF2_TRADING_API_PATH}/listings`, {
				ownerId: ownerId ?? undefined,
			}),
		// Under the Outpost's key: a trade posted, bumped or closed reads again.
		queryKey: [...TRADES_KEY, "owner", ownerId],
	});
	const titan = useQuery({
		enabled: Boolean(ownerId),
		queryFn: () =>
			api.get<TradePostPage>("/api/market/posts", {
				limit: TITAN_POSTS,
				user: steamId,
			}),
		queryKey: [...POSTS_KEY, "profile", steamId],
	});
	return {
		pending: Boolean(ownerId) && (tf2.isLoading || titan.isLoading),
		rows: mergeByBump(
			tf2.data?.items ?? [],
			titan.data?.items ?? [],
			false,
			false
		),
		tf2,
		tf2More: Boolean(tf2.data?.nextCursor),
		titan,
		titanMore: Boolean(titan.data?.nextCursor),
	};
}

type Outpost = ReturnType<typeof useOutpostTrades>;

const rowKey = (row: OutpostRow) =>
	row.kind === "tf2" ? `tf2-${row.listing.id}` : `titan-${row.post.id}`;

function OutpostTrades({
	meId,
	outpost,
	steamId,
}: {
	meId: string | null;
	outpost: Outpost;
	steamId: string;
}) {
	const bookmarks = useBookmarks();
	const { rows, tf2, titan } = outpost;
	const more = outpost.titanMore || outpost.tf2More;
	return (
		<TradesSection
			action={
				outpost.titanMore ? (
					<Link
						className="font-medium text-sm underline underline-offset-2"
						href={`/market?tab=tf2&kind=titan&user=${steamId}` as Route}
						prefetch={false}
					>
						All their Titan trades
					</Link>
				) : null
			}
			count={more ? `${rows.length}+` : String(rows.length)}
			note="Open trades for Titan items and TF2 items, last bumped first."
			title="On the Outpost"
		>
			{tf2.error ? (
				<QueryError
					className="rounded-xl bg-card"
					error={tf2.error}
					onRetry={() => tf2.refetch()}
					title="Couldn't load the TF2 trades"
				/>
			) : null}
			{titan.error ? (
				<QueryError
					className="rounded-xl bg-card"
					error={titan.error}
					onRetry={() => titan.refetch()}
					title="Couldn't load the Titan trades"
				/>
			) : null}
			{rows.length > 0 ? (
				<ul className="space-y-3">
					{rows.map((row) => (
						<li key={rowKey(row)}>
							{row.kind === "tf2" ? (
								<TradeRow
									bookmarks={bookmarks}
									listing={row.listing}
									meId={meId}
								/>
							) : (
								<PostCard post={row.post} />
							)}
						</li>
					))}
				</ul>
			) : null}
		</TradesSection>
	);
}

function TradesSkeleton() {
	return (
		<div
			aria-busy="true"
			aria-label="Loading trades"
			className="space-y-6"
			role="status"
		>
			<div className="space-y-3">
				<SkeletonList className="h-44 rounded-xl" count={2} />
			</div>
			<div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
				<SkeletonList className="aspect-[3/4] rounded-xl" count={4} />
			</div>
		</div>
	);
}

function PrivateTrades({ message }: { message: string }) {
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<LockIcon />
				</EmptyMedia>
				<EmptyTitle>Trades are private</EmptyTitle>
				<EmptyDescription>{message}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

function NoTrades({ own, steamId }: { own: boolean; steamId: string }) {
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<ArrowLeftRightIcon />
				</EmptyMedia>
				<EmptyTitle>{own ? "Nothing up for trade" : "No listings"}</EmptyTitle>
				<EmptyDescription>
					{own
						? "Your open Outpost trades and your items for sale on the Market show up here for everyone who visits your profile."
						: "This player has no open trades on the Outpost and nothing for sale on the Market."}
				</EmptyDescription>
			</EmptyHeader>
			{own ? (
				<EmptyContent className="flex-row flex-wrap justify-center">
					<OwnTradeButtons steamId={steamId} />
				</EmptyContent>
			) : null}
		</Empty>
	);
}

/** The Trades tab of /u/[steamId]. */
export function ProfileTrades({ steamId }: { steamId: string }) {
	const me = useMe();
	const own = me.data?.profile?.steamId === steamId;
	const trades = useQuery({
		queryFn: () => api.get<Trades>(`/api/social/profiles/${steamId}/trades`),
		queryKey: ["social", "profile-trades", steamId],
		// A private or missing profile answers the same on a second try.
		retry: (count, failure) =>
			!(failure instanceof ApiError && failure.status < 500) && count < 2,
	});
	const outpost = useOutpostTrades(steamId, trades.data?.ownerId ?? null);
	const { error } = trades;
	if (error instanceof ApiError && error.status === 403 && !trades.data) {
		return <PrivateTrades message={error.message} />;
	}
	if (error && !trades.data) {
		return (
			<QueryError
				error={error}
				onRetry={() => trades.refetch()}
				title="Couldn't load the trades"
			/>
		);
	}
	if (!trades.data || outpost.pending) {
		return <TradesSkeleton />;
	}
	const { listings, moreListings, recent } = trades.data;
	const outpostShown =
		outpost.rows.length > 0 ||
		Boolean(outpost.tf2.error) ||
		Boolean(outpost.titan.error);
	if (!outpostShown && listings.length === 0 && recent.length === 0) {
		return <NoTrades own={own} steamId={steamId} />;
	}
	return (
		<div className="space-y-8">
			{own ? (
				<div className="flex flex-wrap gap-2">
					<OwnTradeButtons steamId={steamId} />
				</div>
			) : null}
			{outpostShown ? (
				<OutpostTrades
					meId={me.data?.user.id ?? null}
					outpost={outpost}
					steamId={steamId}
				/>
			) : null}
			{listings.length > 0 ? (
				<ForSale listings={listings} more={moreListings} own={own} />
			) : null}
			{recent.length > 0 ? <RecentTrades trades={recent} /> : null}
		</div>
	);
}
