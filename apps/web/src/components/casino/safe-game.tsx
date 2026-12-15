"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BombIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { Credits, Num } from "@/components/core/num";
import { QueryError } from "@/components/site/query-state";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { SAFE_KEY, safeAttemptsKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { LiveTimeAgo } from "./countdown";
import { countLabel, formatDuration, ordinal, padCode } from "./format";
import { QueryState } from "./query-state";
import { Safe3D, type SafeHandle, type SafeOutcome } from "./safe-3d/safe-3d";
import type { SafeAttempt, SafeView, TryCodeResult } from "./types";
import { UserChip } from "./user-chip";

function safeOutcome(result: TryCodeResult): SafeOutcome {
	if (result.result === "unlocked") {
		return "unlocked";
	}
	return result.exploded ? "exploded" : "locked";
}

const BLOCKS = Array.from({ length: 10 }, (_, i) => i);

function useAttemptsFeed(safeId: string | undefined) {
	const [items, setItems] = useState<SafeAttempt[]>([]);
	const [cursor, setCursor] = useState<string | undefined>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: reset the feed when the safe changes
	useEffect(() => {
		setItems([]);
		setCursor(undefined);
	}, [safeId]);
	const query = useQuery({
		enabled: Boolean(safeId),
		queryFn: () =>
			api.get<{ items: SafeAttempt[] }>("/api/casino/safe/attempts", {
				after: cursor,
				limit: 30,
				safeId,
			}),
		queryKey: safeAttemptsKey(safeId, cursor),
		refetchInterval: livePoll(3000),
		retry: false,
	});
	useEffect(() => {
		const fresh = query.data?.items ?? [];
		const [newest] = fresh;
		if (!newest) {
			return;
		}
		setItems((prev) => {
			const seen = new Set(prev.map((p) => p.id));
			return [...fresh.filter((f) => !seen.has(f.id)), ...prev].slice(0, 50);
		});
		setCursor(newest.id);
	}, [query.data]);
	return {
		error: items.length === 0 ? query.error : null,
		items,
		loading: query.isPending && items.length === 0,
		retry: () => query.refetch(),
	};
}

export function SafeGame({ initial }: { initial: SafeView | null }) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const me = useMe();
	const [block, setBlock] = useState(0);
	const [manual, setManual] = useState("");
	const [mine, setMine] = useState<number[]>([]);
	const safe3d = useRef<SafeHandle | null>(null);
	// Set when our own try opened or blew up the safe: its animation already
	// brings the next safe in, so the poll must not bring it in again.
	const ownRespawn = useRef<boolean>(false);
	const query = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<SafeView>("/api/casino/safe"),
		queryKey: SAFE_KEY,
		refetchInterval: livePoll(5000),
		retry: false,
	});
	const view = query.data;
	const feed = useAttemptsFeed(view?.safe.id);
	const safeId = view?.safe.id;
	const lastSafe = useRef(safeId);
	// Someone else opened or blew up the safe: show the new one arriving.
	useEffect(() => {
		if (lastSafe.current && safeId && lastSafe.current !== safeId) {
			if (ownRespawn.current) {
				ownRespawn.current = false;
			} else {
				safe3d.current?.arrive();
			}
		}
		lastSafe.current = safeId;
	}, [safeId]);

	const attempt = useMutation({
		mutationFn: (code: number) =>
			api.post<TryCodeResult>("/api/casino/safe/try", {
				code,
				safeId: view?.safe.id,
			}),
		onMutate: (code) => {
			safe3d.current?.spin(code);
		},
		onError: async (error) => {
			await safe3d.current?.react("error");
			if (error instanceof ApiError && error.status === 401) {
				toast.error("Sign in to try a code.");
			} else {
				toast.error(error.message);
			}
			queryClient.invalidateQueries({ queryKey: SAFE_KEY });
		},
		onSuccess: async (result, code) => {
			const outcome = safeOutcome(result);
			ownRespawn.current = outcome !== "locked";
			await safe3d.current?.react(outcome);
			if (result.result === "unlocked") {
				toast.success("Congratulations!", { description: result.message });
			} else {
				setMine((m) => [...m, code]);
				toast(`${padCode(code)} failed`, {
					description: result.exploded
						? "The safe exploded! A new one has spawned."
						: `The safe now holds ${formatCredits(result.pot)}.`,
					icon: result.exploded ? undefined : creditsToastIcon,
				});
			}
			queryClient.invalidateQueries({ queryKey: SAFE_KEY });
			invalidateMe();
		},
	});

	if (!view) {
		return query.error ? (
			<QueryError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load the safe"
			/>
		) : (
			<Skeleton className="h-[32rem]" />
		);
	}
	const tried = new Set(view.triedCodes);
	const signedIn = Boolean(me.data);
	const luckycoins = me.data?.balances.luckycoins ?? view.luckycoins ?? 0;
	const canTry =
		signedIn && luckycoins >= view.rules.attemptCost && !attempt.isPending;
	const manualCode = Number(manual);
	const manualValid =
		manual.length > 0 &&
		Number.isInteger(manualCode) &&
		manualCode >= 0 &&
		manualCode <= 9999;
	const prev = view.previous;

	return (
		<div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
			<div className="space-y-4">
				<Card>
					<CardContent className="grid gap-6 py-2 sm:grid-cols-[auto_1fr] sm:items-center">
						<Safe3D
							className="-my-2 h-72 w-full sm:h-80 sm:w-96"
							ref={safe3d}
						/>
						<div className="space-y-2">
							<p className="flex items-center gap-3 font-semibold text-5xl text-success tabular-nums">
								<Coin3D size={44} />
								<Credits cents={view.safe.pot} />
								<span className="sr-only"> credits</span>
							</p>
							<p className="text-muted-foreground text-sm">
								This is the{" "}
								<strong className="text-foreground">
									{ordinal(view.safe.number)}
								</strong>{" "}
								safe · started <LiveTimeAgo date={view.safe.startedAt} /> ·{" "}
								{countLabel(view.safe.attemptCount, "attempt", "attempts")}
							</p>
							{prev ? (
								<p className="text-sm">
									{prev.status === "unlocked" ? (
										<>
											The last safe was opened by{" "}
											<UserChip className="align-middle" user={prev.winner} />{" "}
											in {formatDuration(prev.durationSec ?? 0)} and contained{" "}
											<span className="text-success">
												<Credits cents={prev.pot} />
											</span>
											.
										</>
									) : (
										<>
											<BombIcon className="inline size-4" /> The last safe
											exploded after {formatDuration(prev.durationSec ?? 0)}.
										</>
									)}
								</p>
							) : null}
						</div>
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>Keypad</CardTitle>
						<CardDescription>
							Each try costs {view.rules.attemptCost} lucky coins. Codes already
							tried by anyone are disabled.
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-3">
						<form
							className="flex gap-2"
							onSubmit={(e) => {
								e.preventDefault();
								if (manualValid) {
									attempt.mutate(manualCode);
								}
							}}
						>
							<Input
								aria-label="Safe code"
								className="max-w-32 tabular-nums"
								inputMode="numeric"
								maxLength={4}
								onChange={(e) => setManual(e.target.value.replace(/\D/gu, ""))}
								placeholder="0000"
								value={manual}
							/>
							<Button
								disabled={!(canTry && manualValid) || tried.has(manualCode)}
								type="submit"
							>
								Try code
							</Button>
						</form>
						<div className="flex flex-wrap gap-1">
							{BLOCKS.map((b) => (
								<Button
									key={b}
									onClick={() => setBlock(b)}
									size="sm"
									variant={b === block ? "default" : "outline"}
								>
									{b}xxx
								</Button>
							))}
						</div>
						<section
							aria-label="Codes"
							className="grid max-h-[28rem] grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] gap-1 overflow-y-auto pr-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
							// biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-reachable
							tabIndex={0}
						>
							{Array.from({ length: 1000 }, (_, i) => {
								const code = block * 1000 + i;
								const isTried = tried.has(code);
								const isMine = mine.includes(code);
								return (
									<button
										className={cn(
											"h-7 rounded border text-xs tabular-nums transition-colors",
											isTried
												? "cursor-not-allowed border-transparent text-muted-foreground/40 line-through"
												: "hover:border-foreground hover:bg-accent",
											isMine && "text-destructive"
										)}
										disabled={isTried || !canTry}
										key={code}
										onClick={() => attempt.mutate(code)}
										type="button"
									>
										{padCode(code)}
									</button>
								);
							})}
						</section>
					</CardContent>
				</Card>
			</div>

			<div className="space-y-4">
				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2 text-2xl tabular-nums">
							{signedIn ? (
								<>
									<Coin3D currency="luckycoins" size={30} />
									<Num value={luckycoins} />
								</>
							) : (
								"—"
							)}
						</CardTitle>
						<CardDescription>
							{signedIn ? "Lucky coins" : "Sign in to play"}
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-1 text-sm">
						<p>
							<span className="tabular-nums">{view.chance.toFixed(2)}%</span>{" "}
							<span className="text-muted-foreground">
								of all codes have been tried
							</span>
						</p>
						{signedIn ? (
							<p className="text-muted-foreground">
								You tried {countLabel(view.myAttempts, "code", "codes")} on this
								safe.
							</p>
						) : null}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>Round integrity</CardTitle>
						<CardDescription>
							Generated at the start of every round to verify its integrity.
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-2 text-xs">
						<p>
							<span className="text-muted-foreground">Public seed </span>
							<span className="break-all">{view.safe.publicSeed}</span>
						</p>
						<p className="break-all">
							<span className="text-muted-foreground">Hash </span>
							<Link
								className="underline-offset-2 hover:underline"
								href={`/arcade/breakthesafe/fair?hash=${view.safe.hash}`}
							>
								{view.safe.hash}
							</Link>
						</p>
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>Tutorial</CardTitle>
					</CardHeader>
					<CardContent className="space-y-3 text-muted-foreground text-sm">
						<p>
							A frantic attempt by everyone to open a safe full of money. Use
							your lucky coins to guess the 4-digit PIN; each try costs{" "}
							{view.rules.attemptCost} coins. A new safe holds{" "}
							<Credits cents={view.rules.basePot} /> and grows every hour. Every
							failed attempt adds <Credits cents={view.rules.failIncrement} />.
						</p>
						<p>
							<span className="font-medium text-success">Opened: </span>the
							person who cracks it takes the entire pot.
						</p>
						<p>
							<span className="font-medium text-destructive">Not opened: </span>
							the safe explodes at <Credits cents={view.rules.explodeAt} /> and
							a new <Credits cents={view.rules.basePot} /> safe spawns.
						</p>
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>Latest attempts</CardTitle>
					</CardHeader>
					<CardContent className="space-y-1.5">
						<QueryState
							empty={
								<p className="text-muted-foreground text-sm">
									No attempts on this safe yet.
								</p>
							}
							error={feed.error}
							errorTitle="Couldn't load the attempts"
							isEmpty={feed.items.length === 0}
							loading={feed.loading}
							onRetry={feed.retry}
							skeleton={<Skeleton className="h-24" />}
						>
							{feed.items.map((a) => (
								<div
									className="flex items-center justify-between gap-2 text-sm"
									key={a.id}
								>
									<UserChip user={a.user} />
									<div className="flex shrink-0 items-center gap-2">
										<Badge className="tabular-nums" variant="outline">
											{padCode(a.code)}
										</Badge>
										<span className="text-muted-foreground text-xs">
											<LiveTimeAgo date={a.createdAt} />
										</span>
									</div>
								</div>
							))}
						</QueryState>
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
