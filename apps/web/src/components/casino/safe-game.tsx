"use client";

import { Card, CardContent } from "@hype/ui/components/card";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { QueryError } from "@/components/site/query-state";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { useAttemptKeys } from "@/lib/attempt-keys";
import { SAFE_KEY, safeAttemptsKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { randomSafeCode, SAFE_CODES } from "./quick-stake";
import { Safe3D, type SafeHandle } from "./safe-3d/safe-3d";
import { AttemptStatus } from "./safe-attempt-status";
import { ATTEMPTS_READ, mergeAttempts } from "./safe-attempts";
import { SafeBonusButton } from "./safe-bonus-button";
import {
	codeOf,
	EMPTY_ENTRY,
	erase,
	fillCode,
	spokenEntry,
	tryButton,
	turnedWheel,
	typeDigit,
} from "./safe-code-entry";
import { CodeWheels, type CodeWheelsHandle } from "./safe-code-wheels";
import { CodesBoard } from "./safe-codes-board";
import { SafeKeypad } from "./safe-keypad";
import { type AttemptsFeed, PastCodes } from "./safe-past-codes";
import { QuickTries } from "./safe-quick-tries";
import {
	type AttemptReport,
	attemptReport,
	failedReport,
	safeOutcome,
} from "./safe-report";
import { RoundInfo, SafeFacts } from "./safe-round-info";
import { type Attempt, sendTry } from "./safe-try";
import { TryBar } from "./safe-try-bar";
import type { SafeAttempt, SafeView } from "./types";

function useAttemptsFeed(safeId: string | undefined): AttemptsFeed {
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
				limit: ATTEMPTS_READ,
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
		setItems((prev) => mergeAttempts(prev, fresh));
		setCursor(newest.id);
	}, [query.data]);
	return {
		error: items.length === 0 ? query.error : null,
		items,
		loading: query.isPending && items.length === 0,
		retry: () => query.refetch(),
	};
}

/** What the wheels say to a screen reader, and whether the code is used up. */
function SpokenCode({ text }: { text: string }) {
	return (
		<p aria-live="polite" className="sr-only" role="status">
			{text}
		</p>
	);
}

export function SafeGame({ initial }: { initial: SafeView | null }) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const me = useMe();
	const [entry, setEntry] = useState(EMPTY_ENTRY);
	const [report, setReport] = useState<AttemptReport | null>(null);
	// Codes tried here that the safe's own list may not show yet.
	const [mine, setMine] = useState<Attempt[]>([]);
	const safe3d = useRef<SafeHandle | null>(null);
	const wheels = useRef<CodeWheelsHandle | null>(null);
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
	const safeId = view?.safe.id;
	const feed = useAttemptsFeed(safeId);
	const lastSafe = useRef(safeId);
	// Someone else opened or blew up the safe: show the new one arriving.
	useEffect(() => {
		if (lastSafe.current && safeId && lastSafe.current !== safeId) {
			if (ownRespawn.current) {
				ownRespawn.current = false;
			} else {
				safe3d.current?.arrive();
				setReport(null);
			}
		}
		lastSafe.current = safeId;
	}, [safeId]);

	// The 3D dial follows the wheels, whatever changed them.
	const lastEntry = useRef(entry);
	useEffect(() => {
		const turned = turnedWheel(lastEntry.current, entry);
		lastEntry.current = entry;
		if (turned) {
			safe3d.current?.turn(turned.digit, turned.wheel);
		}
	}, [entry]);

	const tryKeys = useAttemptKeys();
	const attempt = useMutation({
		mutationFn: (tried: Attempt) => sendTry(tryKeys, tried),
		onError: async (error, { code }) => {
			await safe3d.current?.react("error");
			setReport(failedReport(code, error));
			queryClient.invalidateQueries({ queryKey: SAFE_KEY });
		},
		onMutate: ({ code }) => {
			setReport(null);
			safe3d.current?.spin(code);
		},
		onSuccess: async (result, tried) => {
			const outcome = safeOutcome(result);
			// After a slow answer the next safe can be here already.
			ownRespawn.current =
				outcome !== "locked" && lastSafe.current === tried.safeId;
			await safe3d.current?.react(outcome);
			setReport(attemptReport(tried.code, result));
			setMine((before) => [...before, tried]);
			// Ready for the next code, unless one is being entered already.
			setEntry((now) => (codeOf(now) === tried.code ? EMPTY_ENTRY : now));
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
	const { rules, safe } = view;
	const taken = new Set([
		...view.triedCodes,
		...mine.filter((m) => m.safeId === safe.id).map((m) => m.code),
	]);
	const signedIn = Boolean(me.data);
	const luckycoins = me.data?.balances.luckycoins ?? view.luckycoins ?? 0;
	const trying = attempt.isPending ? (attempt.variables?.code ?? null) : null;
	const entered = codeOf(entry);
	const button = tryButton({
		cost: rules.attemptCost,
		entry,
		luckycoins,
		taken,
		trying,
	});

	/** Typing and Enter go on from the wheels after a click; not on touch. */
	const toWheels = (wheel: number) => {
		if (window.matchMedia("(pointer: fine)").matches) {
			wheels.current?.focus(wheel);
		}
	};
	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (signedIn && button.ready && entered !== null) {
			attempt.mutate({ code: entered, safeId: safe.id });
			toWheels(entry.at);
		}
	};

	return (
		<div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr]">
			<div className="space-y-4">
				<Card>
					<CardContent className="@container">
						<div className="grid @2xl:grid-cols-[minmax(0,1fr)_21rem] grid-cols-1 @2xl:items-center gap-4">
							<Safe3D className="@2xl:h-96 @md:h-60 h-44 w-full" ref={safe3d} />
							<form
								className="mx-auto grid w-full min-w-0 max-w-md gap-3"
								onSubmit={submit}
							>
								<AttemptStatus report={report} trying={trying} />
								<CodeWheels entry={entry} onChange={setEntry} ref={wheels} />
								<SafeKeypad
									onClear={() => {
										setEntry(EMPTY_ENTRY);
										toWheels(0);
									}}
									onDigit={(digit) => setEntry((now) => typeDigit(now, digit))}
									onErase={() => setEntry(erase)}
									onRandom={() => {
										const random = randomSafeCode(taken);
										if (random !== null) {
											setEntry(fillCode(random));
											toWheels(3);
										}
									}}
									randomLeft={taken.size < SAFE_CODES}
								/>
								<TryBar
									bonus={safe.bonus}
									busy={trying !== null}
									button={button}
									cost={rules.attemptCost}
									luckycoins={luckycoins}
									pot={safe.pot}
									signedIn={signedIn}
								/>
								<SpokenCode
									text={spokenEntry(
										entry,
										entered !== null && taken.has(entered)
									)}
								/>
							</form>
						</div>
						<div className="flex flex-wrap items-end justify-between gap-3 pt-4">
							<SafeFacts view={view} />
							<SafeBonusButton safe={safe} />
						</div>
					</CardContent>
				</Card>
				{signedIn ? (
					<Card>
						<CardContent>
							<QuickTries
								cost={rules.attemptCost}
								luckycoins={luckycoins}
								onTried={async (result) => {
									const last = result.codes.at(-1);
									if (last === undefined) {
										return;
									}
									// The batch has its own result; an older one would mislead.
									setReport(null);
									setMine((before) => [
										...before,
										...result.codes.map((c) => ({ code: c, safeId: safe.id })),
									]);
									const outcome = safeOutcome(result);
									ownRespawn.current = outcome !== "locked";
									safe3d.current?.spin(last);
									await safe3d.current?.react(outcome);
								}}
								ready={luckycoins >= rules.attemptCost && trying === null}
								safeId={safe.id}
								untried={SAFE_CODES - taken.size}
							/>
						</CardContent>
					</Card>
				) : null}
			</div>

			<div className="space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
				<PastCodes
					chance={view.chance}
					feed={feed}
					myAttempts={signedIn ? view.myAttempts : null}
					total={view.safe.attemptCount}
				/>
				<RoundInfo view={view} />
			</div>

			<CodesBoard
				chosen={entered}
				onPick={(code) => {
					setEntry(fillCode(code));
					// Brings the wheels back into view, on phones too.
					wheels.current?.focus(3);
				}}
				taken={taken}
			/>
		</div>
	);
}
