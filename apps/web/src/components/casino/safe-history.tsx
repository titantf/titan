"use client";

import type { SafeOutcome } from "@hype/contracts/casino-history";
import { SAFE_OUTCOMES } from "@hype/contracts/casino-history";
import { Badge } from "@hype/ui/components/badge";
import { useQuery } from "@tanstack/react-query";
import { BombIcon, ChevronRightIcon, LockKeyholeOpenIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { formatCredits, formatNumber } from "@/lib/format";
import { CursorList, useCursorList } from "./cursor-list";
import { formatDateTime, formatDuration, padCode } from "./format";
import type { HistoryFilter } from "./history-controls";
import {
	HistoryControls,
	historyNoMatches,
	useHistoryView,
} from "./history-controls";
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
				<div className="divide-y text-sm">
					{items.map((a) => (
						<div
							className="flex items-center justify-between gap-2 py-1.5"
							key={a.id}
						>
							<UserChip user={a.user} />
							<div className="flex items-center gap-3">
								<span className="font-mono">{padCode(a.code)}</span>
								<span className="text-muted-foreground w-24 text-right text-xs">
									<RelativeTime date={a.createdAt} />
								</span>
							</div>
						</div>
					))}
					{items.length === 100 ? (
						<p className="text-muted-foreground pt-2 text-xs">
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
		<div className="rounded-lg border">
			<button
				className="hover:bg-accent/40 flex w-full flex-wrap items-center gap-3 p-3 text-left"
				onClick={() => setOpen((o) => !o)}
				type="button"
			>
				<ChevronRightIcon
					className={`size-4 transition-transform ${open ? "rotate-90" : ""}`}
				/>
				{unlocked ? (
					<LockKeyholeOpenIcon className="text-success size-4" />
				) : (
					<BombIcon className="text-destructive size-4" />
				)}
				<span className="font-medium">Safe #{safe.number}</span>
				<span className="text-success inline-flex items-center gap-1 font-mono">
					<CreditsIcon className="size-4" />
					{formatCredits(safe.pot)}
				</span>
				<Badge className="font-mono" variant="outline">
					PIN {padCode(safe.code)}
				</Badge>
				<span className="text-muted-foreground text-xs">
					{formatDuration(safe.durationSec ?? 0)} ·{" "}
					{formatNumber(safe.attemptCount)} attempts
				</span>
				<span className="ml-auto text-sm">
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
				<div className="space-y-3 border-t p-3">
					<dl className="grid gap-1 text-xs">
						<div className="flex flex-wrap gap-2">
							<dt className="text-muted-foreground">Hash</dt>
							<dd className="font-mono break-all">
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
							<dd className="font-mono">{safe.serverSeed}</dd>
						</div>
						<div className="flex flex-wrap gap-2">
							<dt className="text-muted-foreground">Public seed</dt>
							<dd className="font-mono">{safe.publicSeed}</dd>
						</div>
						<div className="flex flex-wrap gap-2">
							<dt className="text-muted-foreground">Ended</dt>
							<dd>{safe.endedAt ? formatDateTime(safe.endedAt) : "—"}</dd>
						</div>
					</dl>
					<Attempts safeId={safe.id} />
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
		<div className="space-y-4">
			<HistoryControls
				filter={OUTCOME}
				noun={["safe", "safes"]}
				path={PATH}
				placeholder="Search by opener, SteamID or #safe number"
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
	);
}
