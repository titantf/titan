"use client";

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
import { Progress } from "@hype/ui/components/progress";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useInvalidateStakeItems } from "@/components/casino/stake-picker";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { CreditsIcon } from "@/components/core/currency-icon";
import { RollingNumber } from "@/components/core/micro/rolling-number";
import { SfxToggle } from "@/components/core/micro/sfx-toggle";
import { Credits } from "@/components/core/num";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { formatCredits, formatCreditsFull } from "@/lib/format";
import { useHoldWindows } from "@/lib/hold-windows";
import { JACKPOT_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { tellHere } from "@/lib/told-here";
import { ItemTile, Mono, PlayerChip } from "./bits";
import { type DrawnRound, JackpotDraw } from "./jackpot-draw";
import { countdownState, shadeAt } from "./jackpot-lib";
import { PotDonut } from "./jackpot-wheel";
import { StakeItemDialog } from "./stake-item-dialog";
import type {
	JackpotCurrent,
	JackpotParticipant,
	JackpotResult,
	JackpotRound,
} from "./types";

function useCountdown(target: string) {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		setNow(Date.now());
		const t = setInterval(() => setNow(Date.now()), 1000);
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
		<li className="arcade-row-in flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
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
			<div className="flex min-w-0 flex-1 flex-wrap gap-1">
				{p.items.map((item) => (
					<ItemTile item={item} key={item.id} />
				))}
			</div>
			<div className="text-right sm:w-36">
				<p className="flex items-center justify-end gap-1 font-mono tabular-nums">
					<CreditsIcon className="size-4" />
					<Credits cents={p.deposit} />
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

/** The strip tells who won; a corner notice would give it away. */
const TOLD_BY_THE_STRIP = ["jackpot.won", "jackpot.lost"];

/** The winner is on screen this long before the window with the items opens. */
const ENJOY_MS = 3000;
const LET_GO_MS = 500;

/** The draw to show above the pot, if any, and the time left until the next. */
function useDraw(round: JackpotRound | undefined, first: JackpotRound | null) {
	const [draw, setDraw] = useState<DrawnRound | null>(null);
	const seenRound = useRef<number | null>(first?.round ?? null);
	// The round as last seen, so its pot can slide past once it is drawn.
	const lastRound = useRef<JackpotRound | null>(first);
	const countdown = useCountdown(round?.drawAt ?? round?.nextDrawAt ?? "");

	// A new round number means the previous one was drawn → show its winner.
	// Before paint, so the sliding pot does not blink away for a frame.
	useLayoutEffect(() => {
		if (!round) {
			return;
		}
		const previous = seenRound.current;
		const drawn = lastRound.current;
		seenRound.current = round.round;
		lastRound.current = round;
		if (previous !== null && round.round > previous) {
			const same = drawn?.round === previous;
			const pot = {
				participants: same ? drawn.participants : [],
				round: previous,
			};
			// A pot of one is never drawn: those items went back.
			setDraw(pot.participants.length > 1 ? { ...pot, result: null } : null);
			api
				.get<JackpotResult>(`/api/coinflip/jackpot/rounds/${previous}/result`)
				.then((r) => {
					setDraw(r.ended && r.message ? { ...pot, result: r } : null);
				})
				.catch(() => setDraw(null));
		}
	}, [round]);

	const twoPlayers = round !== undefined && round.participants.length >= 2;
	// The time is up but the server has not drawn yet: the pot already slides.
	const shown: DrawnRound | null =
		round && twoPlayers && countdown.done
			? { participants: round.participants, result: null, round: round.round }
			: draw;
	return { countdown, dismiss: () => setDraw(null), shown, twoPlayers };
}

export function JackpotView({ initial }: { initial: JackpotCurrent | null }) {
	const me = useMe();
	const queryClient = useQueryClient();
	const invalidateStakeItems = useInvalidateStakeItems();
	const [depositing, setDepositing] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [enjoyed, setEnjoyed] = useState<number | null>(null);

	const query = useQuery({
		placeholderData: initial ?? undefined,
		queryFn: () => api.get<JackpotCurrent>("/api/coinflip/jackpot/current"),
		queryKey: JACKPOT_KEY,
		refetchInterval: livePoll(3000),
		retry: false,
	});
	const { data } = query;
	const round = data?.round;
	const { countdown, dismiss, shown, twoPlayers } = useDraw(
		round,
		initial?.round ?? null
	);

	useEffect(() => tellHere(TOLD_BY_THE_STRIP), []);

	useHoldWindows(
		data?.viewer?.entered === true ||
			(shown !== null && shown.round !== enjoyed),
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
	const viewerId = me.data?.user.id ?? null;
	const deposit = async (ids: string[], reset: () => void) => {
		setSubmitting(true);
		try {
			await api.post(`/api/coinflip/jackpot/rounds/${round.round}/deposit`, {
				items: ids,
			});
			toast.success("Deposited into the Super Jackpot");
			reset();
			setDepositing(false);
		} catch (error) {
			toast.error(error instanceof ApiError ? error.message : "Deposit failed");
		} finally {
			setSubmitting(false);
			queryClient.invalidateQueries({ queryKey: ["coinflip"] });
			invalidateStakeItems();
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
					viewerId={viewerId}
				/>
			) : null}

			<div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
				<Card>
					<CardContent className="flex flex-col items-center gap-3 text-center">
						<p className="flex items-center gap-2.5 font-mono font-semibold text-3xl tabular-nums">
							<Coin3D size={30} />
							<RollingNumber
								format={formatCredits}
								full={formatCreditsFull}
								value={round.sum}
							/>
							<span className="sr-only"> credits</span>
						</p>
						<div
							className="w-full space-y-1"
							title={`This pot ends at the next half hour (if at least 2 players) or when it reaches ${round.maxItems} items`}
						>
							<Progress
								aria-label="Pot items"
								value={(round.itemCount / round.maxItems) * 100}
							/>
							<p className="flex items-center justify-center gap-1 font-mono text-muted-foreground text-xs tabular-nums">
								{round.itemCount}/{round.maxItems} items ·{" "}
								<DrawStatus
									done={countdown.done}
									label={countdown.label}
									twoPlayers={twoPlayers}
								/>
							</p>
						</div>
						<PotDonut
							participants={round.participants}
							sum={round.sum}
							viewerId={viewerId}
						/>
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
							<p className="text-muted-foreground text-xs">
								{viewer?.entered
									? `You have a ${viewer.chance.toFixed(2)}% chance of winning`
									: "Deposit items to join this jackpot"}
							</p>
						</div>
						<div className="flex items-center gap-2">
							<SfxToggle />
							{me.data ? (
								<Button
									disabled={viewer?.entered}
									onClick={() => setDepositing(true)}
									size="sm"
									title={
										viewer?.entered
											? "You are already entered into this jackpot"
											: "Join this Super Jackpot by depositing items"
									}
								>
									{viewer?.entered ? "Entered" : "Deposit"}
								</Button>
							) : (
								<Button
									nativeButton={false}
									render={<Link href="/login" />}
									size="sm"
									variant="outline"
								>
									Sign in to play
								</Button>
							)}
						</div>
					</CardHeader>
					<CardContent className="px-0">
						{round.participants.length === 0 ? (
							<Empty className="py-10">
								<EmptyHeader>
									<EmptyTitle>No deposits yet</EmptyTitle>
									<EmptyDescription>
										Be the first to put items in the pot.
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
				One deposit per player per round, up to 50 items. Win chance is your
				deposit value divided by the pot.{" "}
				<Badge variant="outline">10% house cut item → lottery</Badge>
			</p>

			<StakeItemDialog
				actions={({ ids }, reset) => (
					<Button
						disabled={ids.length === 0 || submitting}
						onClick={() => deposit(ids, reset)}
					>
						{submitting ? "Depositing…" : "Join jackpot"}
					</Button>
				)}
				description="Only items with a value can be deposited. You can deposit once per round."
				maxItems={50}
				onOpenChange={setDepositing}
				open={depositing}
				purpose="jackpot"
				title="Deposit items"
			/>
		</div>
	);
}
