"use client";

import { coinsText } from "@hype/contracts/coinflip";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Card, CardContent } from "@hype/ui/components/card";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
	CurrencyAmount,
	CurrencyText,
} from "@/components/core/currency-amount";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { useCloseDialog } from "@/components/site/route-dialog/context";
import { useHashPress } from "@/hooks/use-hash-press";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { coinflipDetailKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { Mono, SideDot } from "./bits";
import { CoinStakeDialog } from "./coin-stake-dialog";
import { SIDE_LABEL } from "./lib";
import type {
	CancelCoinflipResult,
	CoinflipDetail,
	JoinResult,
	Side,
} from "./types";
import { Versus } from "./versus";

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

/** What a cancelled flip gave back to its host. */
const returnedText = ({ coins, items }: CancelCoinflipResult): string =>
	coins > 0
		? `${coinsText(coins)} returned to your balance.`
		: `${items} item${items === 1 ? "" : "s"} returned to your inventory.`;

function JoinBar({
	coins,
	isHost,
	signedIn,
	side,
	onJoin,
	onCancel,
	cancelling,
}: {
	/** What each side puts in; 0: an open game from when items were played. */
	coins: number;
	isHost: boolean;
	signedIn: boolean;
	side: Side;
	onJoin: () => void;
	onCancel: () => void;
	cancelling: boolean;
}) {
	if (isHost) {
		return (
			<div className="flex flex-wrap items-center justify-end gap-3">
				<p className="text-muted-foreground text-sm">
					{coins > 0
						? "Waiting for someone to join your coinflip…"
						: "Nobody can join any more. Take your items back."}
				</p>
				<Button
					disabled={cancelling}
					onClick={onCancel}
					size="sm"
					variant="outline"
				>
					{cancelling
						? "Cancelling…"
						: `Cancel & return ${coins > 0 ? "coins" : "items"}`}
				</Button>
			</div>
		);
	}
	if (coins === 0) {
		return (
			<p className="text-muted-foreground text-sm">
				Nobody can join any more: coinflips are played with lucky coins now.
			</p>
		);
	}
	return (
		<div className="flex justify-end gap-2">
			{signedIn ? (
				<Button onClick={onJoin}>
					<SideDot decorative side={side} />
					Join as {SIDE_LABEL[side]} for
					<CurrencyAmount amount={coins} currency="luckycoins" />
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

/** Instead of the lobby, when there is none to show. */
function Notice({ children }: { children: string }) {
	return (
		<Card>
			<CardContent className="py-10 text-center text-muted-foreground">
				{children}
			</CardContent>
		</Card>
	);
}

const isNotFound = (error: unknown): boolean =>
	error instanceof ApiError && error.status === 404;

/**
 * A flip that is cancelled or that nobody joined in time is deleted, and its
 * host is paid back. The query keeps the open lobby it loaded before.
 */
const isGone = (cf: CoinflipDetail, error: unknown): boolean =>
	!cf.ended && isNotFound(error);

const goneText = (number: number, isHost: boolean): string =>
	`Coinflip #${number} is no longer open. ${isHost ? "You got back what you" : "The host got back what they"} put in.`;

export function CoinflipView({
	number,
	initial,
}: {
	number: number;
	initial: CoinflipDetail | null;
}) {
	const me = useMe();
	const router = useRouter();
	const closeDialog = useCloseDialog();
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const [joining, setJoining] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	// Every settled flip is tossed once as the page shows it, and its result
	// (also the joiner's toast) waits for the coin to land. `live`: the lobby
	// was open while this page was up, so a win is news (confetti).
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
		// Not `placeholderData`: that is gone again when the first read here fails.
		initialData: initial ?? undefined,
		initialDataUpdatedAt: 0,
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
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: ["coinflip"] });
			invalidateMe();
		},
		onSuccess: (res) => {
			toast.success(`Coinflip #${res.number} cancelled. ${returnedText(res)}`);
			if (closeDialog) {
				closeDialog({ refresh: true });
			} else {
				router.push("/arcade/coinflips");
			}
		},
	});
	const cf = query.data;
	const viewerId = me.data?.user.id;
	const isHost = viewerId !== undefined && cf?.host?.userId === viewerId;
	// "Join" in the lobby: the stake to confirm is on screen at once.
	useHashPress(
		"#join",
		Boolean(viewerId && cf && !cf.ended && cf.coins > 0) && !isHost,
		() => setJoining(true)
	);
	if (!cf) {
		if (query.isPending) {
			return <Skeleton className="h-64" />;
		}
		if (query.error && !isNotFound(query.error)) {
			return (
				<QueryError
					error={query.error}
					onRetry={() => query.refetch()}
					title="Couldn't load this coinflip"
				/>
			);
		}
		return <Notice>Coinflip lobby not found.</Notice>;
	}
	if (isGone(cf, query.error)) {
		return <Notice>{goneText(cf.number, isHost)}</Notice>;
	}

	if (!(cf.ended || live)) {
		setLive(true);
	}
	// Joined after all when the answer got lost, or somebody else was first.
	if (joining && cf.ended) {
		setJoining(false);
	}
	const settled = cf.ended && landed;

	const join = async (coins: number) => {
		setSubmitting(true);
		try {
			const res = await api.post<JoinResult>(
				`/api/coinflip/coinflips/${number}/join`,
				{ coins }
			);
			setJoining(false);
			pendingToast.current = res.won;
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
						onReplay={() => setLanded(false)}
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
							cancelling={cancel.isPending || cancel.isSuccess}
							coins={cf.coins}
							isHost={isHost}
							onCancel={() => cancel.mutate()}
							onJoin={() => setJoining(true)}
							side={cf.participantSide}
							signedIn={Boolean(me.data)}
						/>
					)}
				</CardContent>
			</Card>

			<CoinStakeDialog
				actions={(coins) => (
					<Button
						busy={submitting}
						disabled={coins === null}
						onClick={() => {
							if (coins !== null) {
								join(coins);
							}
						}}
					>
						<SideDot decorative side={cf.participantSide} />
						Put in & flip
					</Button>
				)}
				description={
					<CurrencyText>
						{`You play ${SIDE_LABEL[cf.participantSide].toLowerCase()}. The winner gets all ${coinsText(cf.coins * 2)}.`}
					</CurrencyText>
				}
				fixed={cf.coins}
				onOpenChange={setJoining}
				open={joining}
				title={`Join coinflip #${cf.number}`}
			/>
		</div>
	);
}
