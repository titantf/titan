"use client";

import {
	SAFE_OUTCOMES,
	type SafeOutcome,
} from "@hype/contracts/casino-history";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { BombIcon, ChevronRightIcon, LockKeyholeOpenIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Credits, Num } from "@/components/core/num";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { RememberedList } from "@/components/site/remembered-list";
import { api } from "@/lib/api-client";
import { CursorList, useCursorList } from "./cursor-list";
import { formatDateTime, formatDuration } from "./format";
import {
	HistoryControls,
	type HistoryFilter,
	historyNoMatches,
	useHistoryView,
} from "./history-controls";
import { CodeDigits } from "./safe-code-digits";
import { SAMPLE_DATE, sampleHex, sampleUser } from "./samples";
import type { SafeAttempt, SafeHistoryItem } from "./types";
import { UserChip } from "./user-chip";

/** Layout only (never shown): a safe's attempts while they load. */
const SAMPLE_ATTEMPTS: SafeAttempt[] = Array.from({ length: 8 }, (_, n) => ({
	code: 1234 + n * 811,
	createdAt: SAMPLE_DATE,
	id: `sample-attempt-${n}`,
	user: sampleUser(n),
}));

/** Layout only (never shown): ended safes while the history loads. */
const SAMPLE_SAFES: SafeHistoryItem[] = Array.from({ length: 8 }, (_, n) => ({
	attemptCount: 120 + n * 37,
	bonus: 0,
	code: 4821 + n * 97,
	durationSec: 3600 + n * 900,
	endedAt: SAMPLE_DATE,
	hash: sampleHex(64),
	id: `sample-safe-${n}`,
	number: 1480 - n,
	pot: 250_000 + n * 12_500,
	publicSeed: sampleHex(16),
	serverSeed: sampleHex(64),
	startedAt: SAMPLE_DATE,
	status: n % 3 === 2 ? "exploded" : "unlocked",
	winner: n % 3 === 2 ? null : sampleUser(n),
}));

/**
 * An opened safe without attempts is one from the old site, which did not keep
 * them: somebody did try the code that opened it (#5148).
 */
const attemptsUnknown = (safe: SafeHistoryItem) =>
	safe.status === "unlocked" && safe.attemptCount === 0;

function Attempts({ safeId }: { safeId: string }) {
	const query = useQuery({
		queryFn: () =>
			api.get<{ items: SafeAttempt[] }>("/api/casino/safe/attempts", {
				limit: 100,
				safeId,
			}),
		queryKey: ["casino", "safe", "history-attempts", safeId],
	});
	return (
		<QueryView
			data={query.data?.items}
			empty={<p className="text-muted-foreground text-sm">No attempts.</p>}
			error={query.error}
			errorTitle="Couldn't load the attempts"
			isEmpty={(items) => items.length === 0}
			label="Loading the attempts"
			loading={query.isPending}
			onRetry={() => query.refetch()}
			sample={SAMPLE_ATTEMPTS}
		>
			{(items) => (
				<div className="space-y-2 text-sm">
					{items.map((a) => (
						<div className="flex items-center gap-3" key={a.id}>
							<CodeDigits code={a.code} />
							<span className="min-w-0 flex-1">
								<UserChip user={a.user} />
							</span>
							<span className="shrink-0 text-muted-foreground text-xs">
								<RelativeTime date={a.createdAt} />
							</span>
						</div>
					))}
					{items.length === 100 ? (
						<p className="pt-2 text-muted-foreground text-xs">
							Showing the latest 100 attempts.
						</p>
					) : null}
				</div>
			)}
		</QueryView>
	);
}

function SafeRow({ safe }: { safe: SafeHistoryItem }) {
	const [open, setOpen] = useState(false);
	const unlocked = safe.status === "unlocked";
	return (
		<div className="rounded-xl bg-card">
			<button
				aria-expanded={open}
				className="flex w-full flex-wrap items-center gap-3 rounded-xl p-3 text-left outline-none hover:bg-tint focus-visible:ring-3 focus-visible:ring-ring"
				onClick={() => setOpen((o) => !o)}
				type="button"
			>
				<ChevronRightIcon
					className={`size-4 transition-transform ${open ? "rotate-90" : ""}`}
				/>
				{unlocked ? (
					<LockKeyholeOpenIcon className="size-4 text-success" />
				) : (
					<BombIcon className="size-4 text-destructive" />
				)}
				<span className="font-medium">Safe #{safe.number}</span>
				<span className="inline-flex items-center gap-1 text-success tabular-nums">
					<Credits cents={safe.pot} />
				</span>
				{safe.bonus > 0 ? (
					<span className="text-muted-foreground text-xs">
						<Credits cents={safe.bonus} sign="+" /> bonus
					</span>
				) : null}
				<span className="flex items-center gap-1.5 max-sm:order-1">
					<span className="text-muted-foreground text-xs">Code</span>
					<CodeDigits
						code={safe.code}
						size="sm"
						tone={unlocked ? "success" : "wrong"}
					/>
				</span>
				<span className="text-muted-foreground text-xs max-sm:order-1">
					{formatDuration(safe.durationSec ?? 0)}
					{attemptsUnknown(safe) ? null : (
						<>
							{" · "}
							<Num value={safe.attemptCount} />{" "}
							{safe.attemptCount === 1 ? "attempt" : "attempts"}
						</>
					)}
				</span>
				{/* On a phone an opener has a line of their own. */}
				<span
					className={cn(
						"text-sm",
						unlocked ? "max-sm:order-2 sm:ml-auto" : "ml-auto"
					)}
				>
					{unlocked ? (
						<span className="flex items-center gap-1.5">
							<span className="text-muted-foreground">Opened by</span>
							<UserChip user={safe.winner} />
						</span>
					) : (
						<span className="text-destructive">Exploded</span>
					)}
				</span>
			</button>
			{open ? (
				<div className="space-y-3 p-3">
					<dl className="grid gap-1 text-xs">
						<div className="flex flex-wrap gap-2">
							<dt className="text-muted-foreground">Hash</dt>
							<dd className="break-all tabular-nums">
								<Link
									className="hover:underline"
									href={`/arcade/breakthesafe/fair?hash=${safe.hash}`}
								>
									{safe.hash}
								</Link>
							</dd>
						</div>
						<div className="flex flex-wrap gap-2">
							<dt className="text-muted-foreground">Server seed</dt>
							<dd className="tabular-nums">{safe.serverSeed}</dd>
						</div>
						<div className="flex flex-wrap gap-2">
							<dt className="text-muted-foreground">Public seed</dt>
							<dd className="tabular-nums">{safe.publicSeed}</dd>
						</div>
						<div className="flex flex-wrap gap-2">
							<dt className="text-muted-foreground">Ended</dt>
							<dd>
								{safe.endedAt ? formatDateTime(safe.endedAt) : "Not known"}
							</dd>
						</div>
					</dl>
					{attemptsUnknown(safe) ? (
						<p className="text-muted-foreground text-sm">
							The attempts on this safe were not kept.
						</p>
					) : (
						<Attempts safeId={safe.id} />
					)}
				</div>
			) : null}
		</div>
	);
}

const PATH = "/arcade/breakthesafe/history";

/** How a safe ended (`?outcome=`). */
const OUTCOME: HistoryFilter<SafeOutcome> = {
	allLabel: "Any outcome",
	label: "Outcome",
	options: SAFE_OUTCOMES,
	param: "outcome",
};

/**
 * Ended safes, newest or oldest first, searchable by opener (name or
 * SteamID) or safe number, and filtered by outcome.
 */
export function SafeHistory() {
	const view = useHistoryView(OUTCOME);
	const list = useCursorList<SafeHistoryItem>({
		limit: 15,
		params: view.api,
		path: "/api/casino/safe/history",
		queryKey: ["casino", "safe", "history", ...view.key],
	});
	return (
		<RememberedList
			choices="outcome sort"
			className="block"
			name="safe-history"
		>
			<div className="space-y-4">
				<HistoryControls
					filter={OUTCOME}
					noun={["safe", "safes"]}
					path={PATH}
					placeholder="Opener, SteamID or #number"
					total={list.first?.total}
					view={view}
				/>
				<CursorList
					emptyDescription="Opened and exploded safes show up here with their seeds."
					emptyState={historyNoMatches(view, "safes", PATH)}
					emptyTitle="No safes have ended yet"
					errorTitle="Couldn't load the safe history"
					label="Loading the safe history"
					list={list}
					sample={SAMPLE_SAFES}
				>
					{(items) => (
						<div className="space-y-2">
							{items.map((safe) => (
								<SafeRow key={safe.id} safe={safe} />
							))}
						</div>
					)}
				</CursorList>
			</div>
		</RememberedList>
	);
}
