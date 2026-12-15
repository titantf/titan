"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Card, CardContent } from "@hype/ui/components/card";
import { FieldError } from "@hype/ui/components/field";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ScaleIcon, ShieldCheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useInvalidateStakeItems } from "@/components/casino/stake-item-picker";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { coinflipDetailKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { ItemTile, Mono, PlayerAvatar, PlayerName, SideDot } from "./bits";
import { CoinToss } from "./coin-toss";
import { SIDE_LABEL } from "./lib";
import { StakeItemDialog } from "./stake-item-dialog";
import type {
	CancelCoinflipResult,
	CoinflipDetail,
	ItemView,
	JoinResult,
	PlayerCard,
	Side,
} from "./types";

/** What the coin announces once it lands (host and spectators learn the result by polling). */
export function coinResultText(
	side: Side,
	participant: string | null | undefined,
	winner: string | null | undefined
): string {
	const joined = participant ? `${participant} joined — ` : "";
	const won = winner ? ` ${winner} won.` : "";
	return `${joined}${SIDE_LABEL[side]} wins.${won}`;
}

function SideColumn({
	label,
	player,
	side,
	value,
	items,
	outcome,
	live,
	waitingRange,
}: {
	label: string;
	player: PlayerCard | null;
	side: Side;
	value: number | null;
	items: ItemView[];
	/** Set once the coin has landed. */
	outcome: "win" | "lose" | null;
	/** The flip was settled in front of the viewer: the winner lifts. */
	live: boolean;
	waitingRange?: { min: number; max: number };
}) {
	return (
		<div
			className="versus-side flex flex-col items-center gap-2 rounded-2xl bg-muted/40 p-4"
			data-live={live ? "" : undefined}
			data-outcome={outcome ?? undefined}
			data-side={side}
		>
			<p className="text-muted-foreground text-xs uppercase tracking-wide">
				{label}
			</p>
			<PlayerAvatar player={player} size="lg" />
			<div className="flex items-center gap-2">
				<SideDot side={side} />
				{player ? (
					<PlayerName player={player} />
				) : (
					<span className="text-muted-foreground">Waiting…</span>
				)}
				{outcome === "win" ? (
					<Badge className={live ? "arcade-pop-in" : undefined}>Winner</Badge>
				) : null}
			</div>
			{value === null && waitingRange ? (
				<p className="inline-flex items-center gap-1 font-mono text-muted-foreground text-sm tabular-nums">
					<ScaleIcon className="size-3.5" />
					<Credits cents={waitingRange.min} /> –{" "}
					<Credits cents={waitingRange.max} />
				</p>
			) : (
				<p className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums">
					<CreditsIcon className="size-4" />
					<Credits cents={value ?? 0} />
				</p>
			)}
			<div className="flex flex-wrap justify-center gap-1">
				{items.map((item) => (
					<ItemTile item={item} key={item.id} />
				))}
			</div>
		</div>
	);
}

const wonBy = (cf: CoinflipDetail, player: PlayerCard | null) =>
	cf.ended && player !== null && cf.winner?.userId === player.userId;

/** Win or lose for a side, or null until the coin has landed. */
function outcomeOf(
	cf: CoinflipDetail,
	player: PlayerCard | null,
	settled: boolean
): "win" | "lose" | null {
	if (!(settled && cf.winner && player)) {
		return null;
	}
	return wonBy(cf, player) ? "win" : "lose";
}

/** Host, coin and participant side by side (stacked on a phone). */
function Versus({
	cf,
	live,
	settled,
	viewerId,
	onLanded,
}: {
	cf: CoinflipDetail;
	live: boolean;
	settled: boolean;
	viewerId: string | undefined;
	onLanded: () => void;
}) {
	return (
		<div className="grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
			<SideColumn
				items={cf.hostItems}
				label="Host"
				live={live}
				outcome={outcomeOf(cf, cf.host, settled)}
				player={cf.host}
				side={cf.hostSide}
				value={cf.hostSum}
			/>
			{cf.ended && !cf.winningSide ? (
				// Closed without a flip (cancelled): no coin.
				<span aria-hidden="true" className="hidden sm:block" />
			) : (
				<CoinToss
					celebrate={viewerId !== undefined && cf.winner?.userId === viewerId}
					live={live}
					onLanded={onLanded}
					result={
						cf.winningSide
							? coinResultText(
									cf.winningSide,
									cf.participant?.name,
									cf.winner?.name
								)
							: ""
					}
					side={cf.ended ? cf.winningSide : null}
				/>
			)}
			<SideColumn
				items={cf.participantItems}
				label="Participant"
				live={live}
				outcome={outcomeOf(cf, cf.participant, settled)}
				player={cf.participant}
				side={cf.participantSide}
				value={cf.participant ? cf.participantSum : null}
				waitingRange={cf.joinRange}
			/>
		</div>
	);
}

function LobbyHeader({ cf }: { cf: CoinflipDetail }) {
	return (
		<div className="flex flex-wrap items-start justify-between gap-2">
			<div className="min-w-0 space-y-1">
				<p className="font-semibold">Lobby {cf.number}</p>
				<p
					className="text-muted-foreground text-xs"
					title="Generated at the start of every round to verify its integrity"
				>
					Public seed <Mono>{cf.publicSeed}</Mono> · Hash{" "}
					<Link
						className="hover:underline"
						href={`/arcade/coinflips/fair?hash=${cf.hash}` as Route}
					>
						<Mono>{cf.hash}</Mono>
					</Link>
				</p>
			</div>
			<div className="flex items-center gap-2 text-muted-foreground text-xs">
				<span>
					<RelativeTime date={cf.createdAt} />
				</span>
				{cf.ended ? (
					<Badge variant="secondary">Closed</Badge>
				) : (
					<Badge variant="outline">Open</Badge>
				)}
			</div>
		</div>
	);
}

function JoinBar({
	isHost,
	signedIn,
	side,
	onJoin,
	onCancel,
	cancelling,
}: {
	isHost: boolean;
	signedIn: boolean;
	side: Side;
	onJoin: () => void;
	onCancel: () => void;
	cancelling: boolean;
}) {
	if (isHost) {
		return (
			<div className="flex items-center justify-end gap-3">
				<p className="text-muted-foreground text-sm">
					Waiting for someone to join your coinflip…
				</p>
				<Button
					disabled={cancelling}
					onClick={onCancel}
					size="sm"
					variant="outline"
				>
					{cancelling ? "Cancelling…" : "Cancel & return items"}
				</Button>
			</div>
		);
	}
	return (
		<div className="flex justify-end gap-2">
			{signedIn ? (
				<Button onClick={onJoin}>
					<SideDot side={side} />
					Join as {SIDE_LABEL[side]}
				</Button>
			) : (
				<Button
					nativeButton={false}
					render={<Link href="/login" />}
					variant="outline"
				>
					Sign in to join
				</Button>
			)}
		</div>
	);
}

export function CoinflipView({
	number,
	initial,
}: {
	number: number;
	initial: CoinflipDetail | null;
}) {
	const me = useMe();
	const router = useRouter();
	const queryClient = useQueryClient();
	const invalidateStakeItems = useInvalidateStakeItems();
	const [joining, setJoining] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [joinError, setJoinError] = useState<string | null>(null);
	// The lobby was open while this page was up: the flip is tossed in front
	// of the viewer, and its result (also the joiner's toast) waits for the
	// coin to land.
	const [live, setLive] = useState(false);
	const [landed, setLanded] = useState(false);
	const pendingToast = useRef<boolean | null>(null);
	const announce = () => {
		const won = pendingToast.current;
		pendingToast.current = null;
		if (won !== null) {
			toast[won ? "success" : "message"](
				won ? "You won the coinflip!" : "You lost the coinflip."
			);
		}
	};
	const announceRef = useRef(announce);
	announceRef.current = announce;
	// Leaving before the coin lands still tells the joiner how it went.
	useEffect(() => () => announceRef.current(), []);
	const key = coinflipDetailKey(number);
	const query = useQuery({
		placeholderData: initial ?? undefined,
		queryFn: () => api.get<CoinflipDetail>(`/api/coinflip/coinflips/${number}`),
		queryKey: key,
		refetchInterval: livePoll<CoinflipDetail>((d) => (d?.ended ? false : 2000)),
		retry: false,
	});
	const cancel = useMutation({
		mutationFn: () =>
			api.post<CancelCoinflipResult>(
				`/api/coinflip/coinflips/${number}/cancel`,
				{}
			),
		onSettled: () =>
			Promise.all([
				queryClient.invalidateQueries({ queryKey: ["coinflip"] }),
				invalidateStakeItems(),
			]),
		onSuccess: (res) => {
			toast.success(
				`Coinflip #${res.number} cancelled. ${res.returned} item${res.returned === 1 ? "" : "s"} returned to your inventory.`
			);
			router.push("/arcade/coinflips");
		},
	});
	const cf = query.data;
	if (!cf) {
		if (query.isPending) {
			return <Skeleton className="h-64" />;
		}
		const missing =
			query.error instanceof ApiError && query.error.status === 404;
		if (query.error && !missing) {
			return (
				<QueryError
					error={query.error}
					onRetry={() => query.refetch()}
					title="Couldn't load this coinflip"
				/>
			);
		}
		return (
			<Card>
				<CardContent className="py-10 text-center text-muted-foreground">
					Coinflip lobby not found.
				</CardContent>
			</Card>
		);
	}

	if (!(cf.ended || live)) {
		setLive(true);
	}
	const settled = cf.ended && (!live || landed);
	const viewerId = me.data?.user.id;
	const isHost = viewerId !== undefined && cf.host?.userId === viewerId;

	const join = async (ids: string[], reset: () => void) => {
		setSubmitting(true);
		try {
			const res = await api.post<JoinResult>(
				`/api/coinflip/coinflips/${number}/join`,
				{ items: ids }
			);
			reset();
			setJoining(false);
			pendingToast.current = res.won;
		} catch (error) {
			toast.error(error instanceof ApiError ? error.message : "Could not join");
		} finally {
			setSubmitting(false);
			queryClient.invalidateQueries({ queryKey: ["coinflip"] });
			invalidateStakeItems();
		}
	};

	return (
		<div className="space-y-4">
			<Card>
				<CardContent className="space-y-4">
					<LobbyHeader cf={cf} />

					<Versus
						cf={cf}
						live={live}
						onLanded={() => {
							setLanded(true);
							announce();
						}}
						settled={settled}
						viewerId={viewerId}
					/>

					{cf.ended && cf.serverSeed ? (
						<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
							<ShieldCheckIcon className="size-3.5" />
							Server seed revealed: <Mono>{cf.serverSeed}</Mono>
						</p>
					) : null}

					{cf.ended ? null : (
						<JoinBar
							cancelling={cancel.isPending}
							isHost={isHost}
							onCancel={() => cancel.mutate()}
							onJoin={() => setJoining(true)}
							side={cf.participantSide}
							signedIn={Boolean(me.data)}
						/>
					)}
				</CardContent>
			</Card>

			<StakeItemDialog
				actions={({ ids, total }, reset) => {
					const inRange =
						total >= cf.joinRange.min && total <= cf.joinRange.max;
					// Stays enabled (useFormErrors convention): says what is missing.
					let problem: string | null = null;
					if (ids.length === 0) {
						problem = "Pick at least one item to deposit.";
					} else if (!inRange) {
						problem = `Deposit between ${formatCredits(cf.joinRange.min)} and ${formatCredits(cf.joinRange.max)}.`;
					}
					return (
						<div className="flex flex-col items-end gap-1">
							<Button
								aria-describedby={joinError ? "coinflip-join-error" : undefined}
								disabled={submitting}
								onClick={() => {
									if (problem) {
										setJoinError(problem);
										return;
									}
									setJoinError(null);
									join(ids, reset);
								}}
							>
								<SideDot side={cf.participantSide} />
								{submitting ? "Joining…" : "Deposit & flip"}
							</Button>
							{joinError && problem ? (
								<FieldError id="coinflip-join-error">{problem}</FieldError>
							) : null}
						</div>
					);
				}}
				description={
					<>
						Deposit between{" "}
						<span className="font-mono">
							<Credits cents={cf.joinRange.min} /> –{" "}
							<Credits cents={cf.joinRange.max} />
						</span>{" "}
						to match <Credits cents={cf.hostSum} />. You play{" "}
						{SIDE_LABEL[cf.participantSide].toLowerCase()}.
					</>
				}
				maxItems={100}
				onOpenChange={setJoining}
				open={joining}
				purpose="coinflip"
				title={`Join coinflip #${cf.number}`}
			/>
		</div>
	);
}
