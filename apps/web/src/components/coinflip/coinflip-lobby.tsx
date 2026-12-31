"use client";

import { type CreateCoinflipResult, coinsText } from "@hype/contracts/coinflip";
import { filterByWords, searchWords } from "@hype/contracts/search-words";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Card, CardContent, CardHeader } from "@hype/ui/components/card";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EyeIcon, PlusIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useState } from "react";
import { priceLine } from "@/components/casino/stake-price";
import { ItemStrip } from "@/components/items/item-tile";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { QueryError } from "@/components/site/query-state";
import { CommentCount } from "@/components/social/comment-count";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { sendAttempt, useAttemptKeys } from "@/lib/attempt-keys";
import { COINFLIP_LOBBY_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { PlayerChip, SideDot } from "./bits";
import { CoinStakeDialog } from "./coin-stake-dialog";
import { coinflipSearchText } from "./coinflip-search";
import { SIDE_LABEL } from "./lib";
import { StakeAmount } from "./stake-amount";
import type { CoinflipLobby, CoinflipSummary, Side } from "./types";

const SIDES: readonly Side[] = [1, 2];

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
		!cf.ended &&
		cf.coins > 0 &&
		viewerId !== null &&
		cf.host?.userId !== viewerId;
	return (
		// On a phone the player has the first line, everything else the second.
		<li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap">
			<div className="flex w-full min-w-0 items-center gap-3 sm:w-52">
				<SideDot
					side={cf.hostSide}
					title={`The host chose ${SIDE_LABEL[cf.hostSide].toLowerCase()}. The participant automatically gets ${SIDE_LABEL[cf.participantSide].toLowerCase()}.`}
				/>
				<PlayerChip player={cf.host} words={words} />
			</div>
			<div className="min-w-0 flex-1">
				<ItemStrip
					extraOf={priceLine}
					items={cf.hostItems}
					max={12}
					size={36}
				/>
			</div>
			<p
				className="shrink-0 text-right font-semibold sm:w-40"
				title={
					cf.coins > 0
						? `Both players put in ${coinsText(cf.coins)}`
						: "Played with items"
				}
			>
				<StakeAmount cents={cf.hostSum} coins={cf.coins} />
			</p>
			<div className="flex shrink-0 items-center justify-end gap-2 sm:w-40">
				<CommentCount value={cf.commentCount} />
				{joinable ? (
					<Button
						aria-label={`Join coinflip #${cf.number}`}
						nativeButton={false}
						render={<Link href={`${href}#join` as Route} />}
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
	const invalidateMe = useInvalidateMe();
	const [pending, setPending] = useState<Side | null>(null);
	const createKeys = useAttemptKeys();

	const create = async (side: Side, coins: number) => {
		setPending(side);
		try {
			const body = { coins, side };
			const res = await sendAttempt(createKeys, body, (init) =>
				api.post<CreateCoinflipResult>("/api/coinflip/coinflips", body, init)
			);
			toast.success(
				`Coinflip #${res.number} created for ${coinsText(res.coins)}`
			);
			onOpenChange(false);
			queryClient.invalidateQueries({ queryKey: ["coinflip"] });
			router.push(`/arcade/coinflips/${res.number}` as Route);
		} catch (error) {
			toast.error(
				error instanceof ApiError ? error.message : "Could not create coinflip"
			);
		} finally {
			setPending(null);
			invalidateMe();
		}
	};

	return (
		<CoinStakeDialog
			actions={(coins) =>
				SIDES.map((side) => (
					<Button
						busy={pending === side}
						disabled={coins === null || pending !== null}
						key={side}
						onClick={() => {
							if (coins !== null) {
								create(side, coins);
							}
						}}
						variant="outline"
					>
						<SideDot decorative side={side} />
						Create as {SIDE_LABEL[side]}
					</Button>
				))
			}
			description="Pick how many lucky coins to play for, then a side. Whoever joins puts in the same, and the winner gets it all."
			onOpenChange={onOpenChange}
			open={open}
			title="New coinflip"
		/>
	);
}

/** One card of the lobby: its name, how many flips it holds, then the flips. */
function LobbyCard({
	action,
	children,
	count,
	title,
}: {
	action?: ReactNode;
	children: ReactNode;
	/** Null while it is not known. */
	count: number | null;
	title: string;
}) {
	const id = useId();
	return (
		<section aria-labelledby={id}>
			<Card className="gap-0 py-0">
				<CardHeader className="flex min-h-13 flex-row items-center gap-2 py-2">
					<h2 className="font-semibold text-base" id={id}>
						{title}
					</h2>
					{count === null ? null : (
						<Badge className="tabular-nums" variant="secondary">
							{count}
						</Badge>
					)}
					{action ? <div className="ml-auto">{action}</div> : null}
				</CardHeader>
				<CardContent className="px-0">{children}</CardContent>
			</Card>
		</section>
	);
}

function CoinflipRows({
	flips,
	label,
	viewerId,
	words,
}: {
	flips: CoinflipSummary[];
	label: string;
	viewerId: string | null;
	words: readonly string[];
}) {
	return (
		<ul aria-label={label} className="divide-y">
			{flips.map((cf) => (
				<CoinflipRow cf={cf} key={cf.id} viewerId={viewerId} words={words} />
			))}
		</ul>
	);
}

/** New coinflip for a signed-in player, a way to sign in for everyone else. */
function PlayButton({
	signedIn,
	onCreate,
	variant,
}: {
	signedIn: boolean;
	onCreate: () => void;
	variant?: "outline";
}) {
	if (signedIn) {
		return (
			<Button onClick={onCreate} variant={variant}>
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

/** The Open card without a flip: loading, a failed load, no match or none open. */
function NoOpenFlips({
	error,
	onRetry,
	pending,
	play,
	searching,
}: {
	/** The lobby query's error (null or undefined when it loaded). */
	error: unknown;
	onRetry: () => void;
	pending: boolean;
	play: ReactNode;
	/** There are open flips, but the search leaves none. */
	searching: boolean;
}) {
	if (pending) {
		return (
			<div className="space-y-2 p-4">
				{Array.from({ length: 4 }, (_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton
					<Skeleton className="h-12 w-full" key={i} />
				))}
			</div>
		);
	}
	if (searching) {
		return (
			<p className="px-4 py-8 text-center text-muted-foreground text-sm">
				No open coinflip matches your search.
			</p>
		);
	}
	if (error) {
		return (
			<div className="p-4">
				<QueryError
					error={error}
					onRetry={onRetry}
					title="Couldn't load the coinflips"
				/>
			</div>
		);
	}
	return (
		<Empty className="py-10">
			<EmptyHeader>
				<EmptyTitle>No open coinflips</EmptyTitle>
				<EmptyDescription>Start one with your lucky coins.</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>{play}</EmptyContent>
		</Empty>
	);
}

/**
 * The flips to join in one card, the latest finished ones in a second card
 * under it (#5174). Each header counts its own flips, or its matches.
 */
export function LobbyCards({
	error,
	lobby,
	onRetry,
	pending,
	play,
	query,
	viewerId,
}: {
	error: unknown;
	lobby: CoinflipLobby | undefined;
	onRetry: () => void;
	pending: boolean;
	/** The button that starts a flip, for when none is open. */
	play: ReactNode;
	query: string;
	viewerId: string | null;
}) {
	const words = searchWords(query);
	const open = filterByWords(lobby?.open ?? [], query, coinflipSearchText);
	const closed = filterByWords(lobby?.recent ?? [], query, coinflipSearchText);
	return (
		<>
			<LobbyCard count={lobby ? open.length : null} title="Open">
				{open.length > 0 ? (
					<CoinflipRows
						flips={open}
						label="Open coinflips"
						viewerId={viewerId}
						words={words}
					/>
				) : (
					<NoOpenFlips
						error={lobby ? null : error}
						onRetry={onRetry}
						pending={pending}
						play={play}
						searching={(lobby?.open.length ?? 0) > 0}
					/>
				)}
			</LobbyCard>
			{closed.length > 0 ? (
				<LobbyCard
					action={
						<Button
							nativeButton={false}
							render={<Link href="/arcade/coinflips/history" />}
							size="sm"
							variant="ghost"
						>
							View history
						</Button>
					}
					count={closed.length}
					title="Closed"
				>
					<CoinflipRows
						flips={closed}
						label="Closed coinflips"
						viewerId={viewerId}
						words={words}
					/>
				</LobbyCard>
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
		// Not `placeholderData`: that is gone again when the first read here fails.
		initialData: initial ?? undefined,
		initialDataUpdatedAt: 0,
		queryFn: () => api.get<CoinflipLobby>("/api/coinflip/coinflips"),
		queryKey: COINFLIP_LOBBY_KEY,
		refetchInterval: livePoll(3000),
		retry: false,
	});
	const words = searchWords(query);
	const flips = lobby.data ? [...lobby.data.open, ...lobby.data.recent] : [];
	const matches = filterByWords(flips, query, coinflipSearchText).length;
	const noMatch = words.length > 0 && flips.length > 0 && matches === 0;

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
					placeholder="Player, SteamID or #number"
				/>
				<SearchSummary
					clearHref="/arcade/coinflips"
					count={matches}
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
				<LobbyCards
					error={lobby.error}
					lobby={lobby.data}
					onRetry={() => lobby.refetch()}
					pending={lobby.isPending}
					play={
						<PlayButton
							onCreate={() => setCreating(true)}
							signedIn={Boolean(me.data)}
							variant="outline"
						/>
					}
					query={query}
					viewerId={me.data?.user.id ?? null}
				/>
			)}

			<NewCoinflipDialog onOpenChange={setCreating} open={creating} />
		</div>
	);
}
