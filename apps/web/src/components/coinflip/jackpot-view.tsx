"use client";

import { coinsText, type JackpotDepositResult } from "@hype/contracts/coinflip";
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
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { priceLine } from "@/components/casino/stake-price";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { RollingNumber } from "@/components/core/micro/rolling-number";
import { SfxToggle } from "@/components/core/micro/sfx-toggle";
import { ItemTile } from "@/components/items/item-tile";
import { QueryError } from "@/components/site/query-state";
import { PageThread } from "@/components/social/page-thread";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { useHoldWindows } from "@/lib/hold-windows";
import { JACKPOT_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { serverAhead } from "@/lib/server-clock";
import { toast } from "@/lib/toast";
import { tellHere } from "@/lib/told-here";
import { Mono, PlayerChip } from "./bits";
import { CoinStakeDialog } from "./coin-stake-dialog";
import { JackpotDraw } from "./jackpot-draw";
import {
	countdownState,
	type DrawnPot,
	type DrawnRound,
	drawOf,
	shadeAt,
} from "./jackpot-lib";
import { PotDonut } from "./jackpot-wheel";
import { StakeAmount } from "./stake-amount";
import type {
	JackpotCurrent,
	JackpotParticipant,
	JackpotResult,
	JackpotRound,
} from "./types";
import "@/arcade.css";

function useCountdown(target: string) {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		// The draw is at a time of the server, also on a PC whose clock is wrong.
		const tick = () => setNow(Date.now() + serverAhead());
		tick();
		const t = setInterval(tick, 1000);
		return () => clearInterval(t);
	}, []);
	return countdownState(target, now);
}

function DrawStatus({
	twoPlayers,
	done,
	label,
}: {
	twoPlayers: boolean;
	done: boolean;
	label: string;
}) {
	if (!twoPlayers) {
		return <span>waiting for 2 players</span>;
	}
	if (done) {
		// The draw job runs every minute; until the next round arrives the
		// pot is being drawn (not a frozen "0:00").
		return (
			<span className="inline-flex items-center gap-1">
				<Spinner aria-hidden="true" className="size-3" role="presentation" />
				Drawing…
			</span>
		);
	}
	return <span>draw in {label}</span>;
}

function ParticipantRow({
	p,
	index,
	mine,
}: {
	p: JackpotParticipant;
	index: number;
	mine: boolean;
}) {
	return (
		<li className="arcade-row-in grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-3 sm:flex">
			<div className="flex min-w-0 items-center gap-2 sm:w-48">
				<span
					aria-hidden="true"
					className={cn(
						"size-3 shrink-0 rounded-sm border",
						mine && "outline-1 outline-foreground outline-offset-1"
					)}
					data-slice-swatch={index}
					style={{ background: shadeAt(index) }}
				/>
				<PlayerChip player={p.player} />
			</div>
			<div className="flex min-w-0 flex-1 flex-wrap gap-1 max-sm:order-1 max-sm:col-span-full max-sm:empty:hidden">
				{p.items.map((item) => (
					<ItemTile
						extra={priceLine(item)}
						item={item}
						key={item.id}
						size={36}
					/>
				))}
			</div>
			<div className="text-right sm:w-36">
				<p>
					<StakeAmount cents={p.deposit} coins={p.coins} />
				</p>
				<p
					className="font-mono text-muted-foreground text-xs tabular-nums"
					title={`Tickets ${p.tickets.from}–${p.tickets.to}`}
				>
					{p.chance.toFixed(2)}%
				</p>
			</div>
		</li>
	);
}

/** The viewer's chance, or how to enter. */
function JackpotStatus({ viewer }: { viewer: JackpotCurrent["viewer"] }) {
	return (
		<p className="text-muted-foreground text-xs">
			{viewer?.entered
				? `You have a ${viewer.chance.toFixed(2)}% chance of winning`
				: "Put in lucky coins to join this jackpot"}
		</p>
	);
}

/** The way in for a signed-in player, a way to sign in for everyone else. */
function PlayButton({
	entered,
	onDeposit,
	signedIn,
}: {
	entered: boolean;
	onDeposit: () => void;
	signedIn: boolean;
}) {
	if (signedIn) {
		return (
			<Button
				disabled={entered}
				onClick={onDeposit}
				size="sm"
				title={
					entered
						? "You are already entered into this jackpot"
						: "Join this Super Jackpot with lucky coins"
				}
			>
				{entered ? "Entered" : "Join jackpot"}
			</Button>
		);
	}
	return (
		<Button
			nativeButton={false}
			render={<Link href="/login" />}
			size="sm"
			variant="outline"
		>
			Sign in to play
		</Button>
	);
}

/** The strip tells who won; a corner notice would give it away. */
const TOLD_BY_THE_STRIP = ["jackpot.won", "jackpot.lost"];

/** The winner is on screen this long before the window with the prize opens. */
const ENJOY_MS = 3000;
const LET_GO_MS = 500;

/**
 * The draw to show above the pot, if any, and the time left until the next.
 * `read` is false while `round` is only what the server sent with the page:
 * after Back that is a round of an earlier visit, not one drawn just now.
 */
function useDraw(round: JackpotRound | undefined, read: boolean) {
	const [pot, setPot] = useState<DrawnPot | null>(null);
	// The round as last seen, so its pot can slide past once it is drawn.
	const lastRound = useRef<JackpotRound | null>(null);
	const countdown = useCountdown(round?.drawAt ?? round?.nextDrawAt ?? "");
	// Asked for again by itself when it fails: the corner notice about the
	// winner is left out on this page.
	const result = useQuery({
		enabled: pot !== null,
		queryFn: () =>
			api.get<JackpotResult>(
				`/api/coinflip/jackpot/rounds/${pot?.round}/result`
			),
		queryKey: ["coinflip", "jackpot-result", pot?.round],
		staleTime: Number.POSITIVE_INFINITY,
	});

	// A new round number means the previous one was drawn → show its winner.
	// Before paint, so the sliding pot does not blink away for a frame.
	useLayoutEffect(() => {
		const last = lastRound.current;
		if (!(round && read) || (last && round.round < last.round)) {
			return;
		}
		lastRound.current = round;
		if (last && round.round > last.round) {
			setPot({ participants: last.participants, round: last.round });
		}
	}, [read, round]);

	const twoPlayers = round !== undefined && round.participants.length >= 2;
	// The time is up but the server has not drawn yet: the pot already slides.
	const drawing = twoPlayers && countdown.done;
	const shown: DrawnRound | null =
		round && drawing
			? { participants: round.participants, result: null, round: round.round }
			: drawOf(pot, result.data);
	const failed = !drawing && shown?.result === null && result.isError;
	return {
		countdown,
		dismiss: () => setPot(null),
		retry: failed ? () => result.refetch() : undefined,
		shown,
		twoPlayers,
	};
}

export function JackpotView({ initial }: { initial: JackpotCurrent | null }) {
	const me = useMe();
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const [depositing, setDepositing] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [enjoyed, setEnjoyed] = useState<number | null>(null);

	const query = useQuery({
		// Not `placeholderData`: that is gone again when the first read here fails.
		initialData: initial ?? undefined,
		initialDataUpdatedAt: 0,
		queryFn: () => api.get<JackpotCurrent>("/api/coinflip/jackpot/current"),
		queryKey: JACKPOT_KEY,
		refetchInterval: livePoll(3000),
		retry: false,
	});
	const { data } = query;
	const round = data?.round;
	const { countdown, dismiss, retry, shown, twoPlayers } = useDraw(
		round,
		query.dataUpdatedAt > 0
	);

	useEffect(() => tellHere(TOLD_BY_THE_STRIP), []);

	useHoldWindows(
		data?.viewer?.entered === true ||
			(shown !== null && !retry && shown.round !== enjoyed),
		LET_GO_MS
	);

	if (!round && query.error) {
		return (
			<QueryError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load the Super Jackpot"
			/>
		);
	}
	if (!round) {
		return (
			<div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
				<Skeleton className="h-80" />
				<Skeleton className="h-80" />
			</div>
		);
	}

	const viewer = data?.viewer ?? null;
	// In the pot already, also when the answer to the stake got lost.
	if (depositing && viewer?.entered) {
		setDepositing(false);
	}
	const viewerId = me.data?.user.id ?? null;
	const deposit = async (coins: number) => {
		setSubmitting(true);
		try {
			const res = await api.post<JackpotDepositResult>(
				`/api/coinflip/jackpot/rounds/${round.round}/deposit`,
				{ coins }
			);
			toast.success(`${coinsText(res.coins)} put into the Super Jackpot`);
			setDepositing(false);
		} catch (error) {
			toast.error(error instanceof ApiError ? error.message : "Could not join");
		} finally {
			setSubmitting(false);
			queryClient.invalidateQueries({ queryKey: ["coinflip"] });
			invalidateMe();
		}
	};

	return (
		<div className="space-y-4">
			{shown ? (
				<JackpotDraw
					draw={shown}
					key={shown.round}
					onDismiss={dismiss}
					onLanded={(message) => {
						if (message) {
							toast(message);
						}
						window.setTimeout(() => setEnjoyed(shown.round), ENJOY_MS);
					}}
					onRetry={retry}
					viewerId={viewerId}
				/>
			) : null}

			<div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
				<Card>
					<CardContent className="flex flex-col items-center gap-3 text-center">
						<p className="flex items-center gap-2.5 font-mono font-semibold text-3xl tabular-nums">
							<Coin3D currency="luckycoins" size={30} />
							<RollingNumber value={round.coins} />
							<span className="sr-only"> lucky coins</span>
						</p>
						<p
							className="font-mono text-muted-foreground text-xs tabular-nums"
							title="The pot is drawn at the next half hour, once at least 2 players are in"
						>
							<DrawStatus
								done={countdown.done}
								label={countdown.label}
								twoPlayers={twoPlayers}
							/>
						</p>
						<PotDonut participants={round.participants} viewerId={viewerId} />
						<div
							className="w-full space-y-1 text-left text-muted-foreground text-xs"
							title="Generated at the start of every round to verify its integrity"
						>
							<p>
								Public seed <Mono>{round.publicSeed}</Mono>
							</p>
							<p>
								Hash <Mono>{round.hash}</Mono>
							</p>
						</div>
					</CardContent>
				</Card>

				<Card className="gap-0 py-0">
					<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 py-3">
						<div>
							<CardTitle className="text-sm">
								Super Jackpot #{round.round}
							</CardTitle>
							<JackpotStatus viewer={viewer} />
						</div>
						<div className="flex items-center gap-2">
							<SfxToggle />
							<PlayButton
								entered={viewer?.entered === true}
								onDeposit={() => setDepositing(true)}
								signedIn={Boolean(me.data)}
							/>
						</div>
					</CardHeader>
					<CardContent className="px-0">
						{round.participants.length === 0 ? (
							<Empty className="py-10">
								<EmptyHeader>
									<EmptyTitle>Nobody joined yet</EmptyTitle>
									<EmptyDescription>
										Be the first to put lucky coins in the pot.
									</EmptyDescription>
								</EmptyHeader>
							</Empty>
						) : (
							<ul className="divide-y">
								{round.participants.map((p, i) => (
									<ParticipantRow
										index={i}
										key={p.player?.userId ?? p.firstDepositAt}
										mine={viewerId !== null && p.player?.userId === viewerId}
										p={p}
									/>
								))}
							</ul>
						)}
					</CardContent>
				</Card>
			</div>

			<p className="text-muted-foreground text-xs">
				You can join once per round. Your chance is your share of the pot, and
				the winner gets all of it.
			</p>

			<PageThread id={round.round} type="jackpot" />

			<CoinStakeDialog
				actions={(coins) => (
					<Button
						busy={submitting}
						disabled={coins === null}
						onClick={() => {
							if (coins !== null) {
								deposit(coins);
							}
						}}
					>
						Join jackpot
					</Button>
				)}
				description="Pick how many lucky coins to put in. You can join once per round, and the winner gets the whole pot."
				hint={(coins) => (
					<p className="text-muted-foreground text-sm">
						{`Your chance now: ${((coins / (round.coins + coins)) * 100).toFixed(2)}%. It drops as others join.`}
					</p>
				)}
				onOpenChange={setDepositing}
				open={depositing}
				title="Join the Super Jackpot"
			/>
		</div>
	);
}
