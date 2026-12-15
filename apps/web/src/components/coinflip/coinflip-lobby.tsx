"use client";

import { filterByWords, searchWords } from "@hype/contracts/search-words";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EyeIcon, PlusIcon, ScaleIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useInvalidateStakeItems } from "@/components/casino/stake-item-picker";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { COINFLIP_LOBBY_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { ItemStrip, PlayerChip, SideDot } from "./bits";
import { coinflipSearchText } from "./coinflip-search";
import { SIDE_LABEL } from "./lib";
import { StakeItemDialog } from "./stake-item-dialog";
import type { CoinflipLobby, CoinflipSummary, Side } from "./types";

function CoinflipRow({
	cf,
	viewerId,
	words,
}: {
	cf: CoinflipSummary;
	viewerId: string | null;
	words: readonly string[];
}) {
	const href = `/arcade/coinflips/${cf.number}` as Route;
	const joinable =
		!cf.ended && viewerId !== null && cf.host?.userId !== viewerId;
	return (
		<li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
			<div className="flex min-w-0 items-center gap-3 sm:w-52">
				<SideDot
					side={cf.hostSide}
					title={`The host chose ${SIDE_LABEL[cf.hostSide].toLowerCase()}. The participant automatically gets ${SIDE_LABEL[cf.participantSide].toLowerCase()}.`}
				/>
				<PlayerChip player={cf.host} words={words} />
			</div>
			<div className="min-w-0 flex-1">
				<ItemStrip items={cf.hostItems} />
			</div>
			<div
				className="text-right sm:w-40"
				title="Participants must deposit items in this price range"
			>
				<p className="flex items-center justify-end gap-1 font-mono font-semibold tabular-nums">
					<CreditsIcon className="size-4" />
					<Credits cents={cf.hostSum} />
				</p>
				<p className="inline-flex items-center gap-1 font-mono text-muted-foreground text-xs tabular-nums">
					<ScaleIcon className="size-3" />
					<Credits cents={cf.joinRange.min} /> –{" "}
					<Credits cents={cf.joinRange.max} />
				</p>
			</div>
			<div className="flex items-center justify-end gap-2 sm:w-32">
				{cf.ended ? (
					<Badge variant="secondary">Closed</Badge>
				) : (
					<Badge variant="outline">Open</Badge>
				)}
				{joinable ? (
					<Button
						aria-label={`Join coinflip #${cf.number}`}
						nativeButton={false}
						render={<Link href={href} />}
						size="sm"
					>
						Join
					</Button>
				) : (
					<Button
						aria-label={`View coinflip #${cf.number}`}
						nativeButton={false}
						render={<Link href={href} />}
						size="icon-sm"
						variant="ghost"
					>
						<EyeIcon />
					</Button>
				)}
			</div>
		</li>
	);
}

function NewCoinflipDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const invalidateStakeItems = useInvalidateStakeItems();
	const [pending, setPending] = useState<Side | null>(null);

	const create = async (side: Side, ids: string[], reset: () => void) => {
		setPending(side);
		try {
			const res = await api.post<{ number: number }>(
				"/api/coinflip/coinflips",
				{
					items: ids,
					side,
				}
			);
			toast.success(`Coinflip #${res.number} created`);
			reset();
			onOpenChange(false);
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["coinflip"] }),
				invalidateStakeItems(),
			]);
			router.push(`/arcade/coinflips/${res.number}` as Route);
		} catch (error) {
			toast.error(
				error instanceof ApiError ? error.message : "Could not create coinflip"
			);
			invalidateStakeItems();
		} finally {
			setPending(null);
		}
	};

	return (
		<StakeItemDialog
			actions={({ ids, total }, reset) => (
				<>
					<Button
						disabled={ids.length === 0 || total <= 0 || pending !== null}
						onClick={() => create(1, ids, reset)}
						variant="outline"
					>
						<SideDot decorative side={1} />
						{pending === 1 ? "Creating…" : "Create as Red"}
					</Button>
					<Button
						disabled={ids.length === 0 || total <= 0 || pending !== null}
						onClick={() => create(2, ids, reset)}
						variant="outline"
					>
						<SideDot decorative side={2} />
						{pending === 2 ? "Creating…" : "Create as Blue"}
					</Button>
				</>
			)}
			description="Pick the items to wager and a side. Anyone joining must match your value within ±3%."
			maxItems={100}
			onOpenChange={onOpenChange}
			open={open}
			purpose="coinflip"
			title="New coinflip"
		/>
	);
}

/** The open flips, then the recently closed ones under their own heading. */
function CoinflipRows({
	open,
	recent,
	viewerId,
	words,
}: {
	open: CoinflipSummary[];
	recent: CoinflipSummary[];
	viewerId: string | null;
	words: readonly string[];
}) {
	return (
		<>
			{open.length > 0 ? (
				<ul aria-label="Open coinflips" className="divide-y">
					{open.map((cf) => (
						<CoinflipRow
							cf={cf}
							key={cf.id}
							viewerId={viewerId}
							words={words}
						/>
					))}
				</ul>
			) : null}
			{recent.length > 0 ? (
				<>
					<h3 className="border-y bg-muted/40 px-4 py-1.5 font-medium text-muted-foreground text-xs">
						Recently closed
					</h3>
					<ul aria-label="Recently closed coinflips" className="divide-y">
						{recent.map((cf) => (
							<CoinflipRow
								cf={cf}
								key={cf.id}
								viewerId={viewerId}
								words={words}
							/>
						))}
					</ul>
				</>
			) : null}
		</>
	);
}

/** New coinflip for a signed-in player, a way to sign in for everyone else. */
function PlayButton({
	signedIn,
	onCreate,
}: {
	signedIn: boolean;
	onCreate: () => void;
}) {
	if (signedIn) {
		return (
			<Button onClick={onCreate}>
				<PlusIcon />
				New coinflip
			</Button>
		);
	}
	return (
		<Button
			nativeButton={false}
			render={<Link href="/login" />}
			variant="outline"
		>
			Sign in to play
		</Button>
	);
}

/** While loading, after a failed load with nothing to show, or with no flips at all. */
function LobbyState({
	error,
	pending,
	onRetry,
	showsRows,
	total,
}: {
	/** The lobby query's error (null or undefined when it loaded). */
	error: unknown;
	pending: boolean;
	onRetry: () => void;
	showsRows: boolean;
	total: number;
}) {
	return (
		<>
			{pending ? (
				<div className="space-y-2 p-4">
					{Array.from({ length: 4 }, (_, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton
						<Skeleton className="h-12 w-full" key={i} />
					))}
				</div>
			) : null}
			{error && !showsRows ? (
				<div className="p-4">
					<QueryError
						error={error}
						onRetry={onRetry}
						title="Couldn't load the coinflips"
					/>
				</div>
			) : null}
			{!(pending || error) && total === 0 ? (
				<Empty className="py-10">
					<EmptyHeader>
						<EmptyTitle>No coinflips yet</EmptyTitle>
						<EmptyDescription>
							Start one by wagering items from your inventory.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : null}
		</>
	);
}

/**
 * Open coinflips and the latest closed ones. `query` (`?q=`) keeps the flips
 * whose number, players or host items hold every word.
 */
export function CoinflipLobbyView({
	initial,
	query = "",
}: {
	initial: CoinflipLobby | null;
	query?: string;
}) {
	const me = useMe();
	const [creating, setCreating] = useState(false);
	const lobby = useQuery({
		placeholderData: initial ?? undefined,
		queryFn: () => api.get<CoinflipLobby>("/api/coinflip/coinflips"),
		queryKey: COINFLIP_LOBBY_KEY,
		refetchInterval: livePoll(3000),
		retry: false,
	});
	const words = searchWords(query);
	const open = filterByWords(lobby.data?.open ?? [], query, coinflipSearchText);
	const recent = filterByWords(
		lobby.data?.recent ?? [],
		query,
		coinflipSearchText
	);
	const data = lobby.data ? { open, recent } : undefined;
	const total = lobby.data
		? lobby.data.open.length + lobby.data.recent.length
		: 0;
	const rows = [...open, ...recent];
	const viewerId = me.data?.user.id ?? null;
	const noMatch =
		words.length > 0 && total > 0 && rows.length === 0 && !lobby.error;

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-2">
				<PlayButton
					onCreate={() => setCreating(true)}
					signedIn={Boolean(me.data)}
				/>
			</div>

			<div className="max-w-xl space-y-2">
				<ListSearch
					label="Search coinflips"
					placeholder="Search by player, SteamID, item or #number"
				/>
				<SearchSummary
					clearHref="/arcade/coinflips"
					count={rows.length}
					noun={["coinflip", "coinflips"]}
					query={words.length > 0 && lobby.data ? query : ""}
				/>
			</div>

			{noMatch ? (
				<NoMatches
					clearHref="/arcade/coinflips"
					query={query}
					what="coinflips"
				/>
			) : (
				<Card className="gap-0 py-0">
					<CardHeader className="py-3">
						<CardTitle className="flex items-center justify-between text-sm">
							<span>Coinflips</span>
							<span className="font-normal text-muted-foreground text-xs">
								{data
									? `${data.open.length} open · ${data.recent.length} recently closed`
									: null}
							</span>
						</CardTitle>
					</CardHeader>
					<CardContent className="px-0">
						<LobbyState
							error={lobby.error}
							onRetry={() => lobby.refetch()}
							pending={lobby.isPending}
							showsRows={rows.length > 0}
							total={total}
						/>
						{data && rows.length > 0 ? (
							<CoinflipRows
								open={data.open}
								recent={data.recent}
								viewerId={viewerId}
								words={words}
							/>
						) : null}
					</CardContent>
				</Card>
			)}

			<NewCoinflipDialog onOpenChange={setCreating} open={creating} />
		</div>
	);
}
