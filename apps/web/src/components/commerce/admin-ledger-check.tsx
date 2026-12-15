"use client";

import type {
	LedgerCheck,
	LedgerCheckFlag,
	LedgerCheckLine,
	LedgerCheckRun,
} from "@hype/contracts/ledger";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCwIcon, ScaleIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { toast } from "@/lib/toast";

import {
	CURRENCY_LABELS,
	formatAmount,
	formatSigned,
} from "./exchange/ledger-format";
import { toastError } from "./use-api-error";

const RUN_KEY = ["admin", "ledger-check"] as const;

/** "1 balance", "12 balances". */
const balances = (count: number) =>
	`${formatNumberFull(count)} ${count === 1 ? "balance" : "balances"}`;

/** What a finished Check now says. */
function runToast(flagged: number): string {
	if (flagged === 0) {
		return "Every balance matches its ledger.";
	}
	return flagged === 1
		? "1 balance does not match."
		: `${balances(flagged)} do not match.`;
}

/** "Off by +$1.20": how far the balance is from what the ledger adds up to. */
const offBy = (
	line: Pick<LedgerCheckFlag, "balance" | "currency" | "ledger">
) => `Off by ${formatSigned(line.currency, line.balance - line.ledger)}`;

const sampleLine = (
	currency: LedgerCheckLine["currency"]
): LedgerCheckLine => ({
	balance: 1200,
	currency,
	last: 1200,
	ledger: 1200,
	ok: true,
	opening: 1000,
	rows: 12,
});

/** Layout only, never shown. */
const SAMPLE_CHECK: LedgerCheck = {
	checkedAt: "2026-01-01T00:00:00.000Z",
	lines: (["xp", "credits", "gems", "luckycoins", "tokens"] as const).map(
		sampleLine
	),
	ok: true,
};

function CheckLine({ line }: { line: LedgerCheckLine }) {
	return (
		<li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-lg bg-tint px-3 py-2 text-sm">
			<span className="font-medium">{CURRENCY_LABELS[line.currency]}</span>
			<span className="tabular-nums">
				{formatAmount(line.currency, line.balance)}
				{line.ok ? null : (
					<span className="text-muted-foreground">
						{" "}
						vs {formatAmount(line.currency, line.ledger)} in the ledger
					</span>
				)}
			</span>
			<span
				className={cn(
					"w-full text-xs",
					line.ok ? "text-muted-foreground" : "font-medium text-destructive"
				)}
			>
				{line.ok
					? `${formatNumberFull(line.rows)} ${line.rows === 1 ? "row" : "rows"}, matches`
					: offBy(line)}
			</span>
		</li>
	);
}

/** Staff ledger of one player: does each balance equal the sum of its rows? */
export function PlayerLedgerCheck({ userId }: { userId: string }) {
	const { data, error, isPending, refetch, isFetching } = useQuery({
		queryFn: () => api.get<LedgerCheck>(`/api/admin/ledger/${userId}/check`),
		queryKey: ["admin", "ledger-check", userId],
	});
	return (
		<Panel className="mb-4 space-y-3">
			<PanelTitle
				actions={
					<Button
						disabled={isFetching}
						onClick={() => refetch()}
						size="sm"
						variant="outline"
					>
						<RefreshCwIcon className={cn(isFetching && "animate-spin")} />
						Check again
					</Button>
				}
				hint="Each balance should equal the opening amount plus every row since."
				icon={ScaleIcon}
				title={
					<span className="flex flex-wrap items-center gap-2">
						Balance check
						{data ? (
							<StatusPill dot tone={data.ok ? "good" : "bad"}>
								{data.ok ? "All match" : "Mismatch"}
							</StatusPill>
						) : null}
					</span>
				}
			/>
			<QueryView
				data={data}
				error={error}
				errorTitle="Couldn't check the balances"
				label="Checking the balances"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_CHECK}
			>
				{(check) => (
					<ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
						{check.lines.map((line) => (
							<CheckLine key={line.currency} line={line} />
						))}
					</ul>
				)}
			</QueryView>
		</Panel>
	);
}

/** Layout only, never shown. */
const SAMPLE_RUN: LedgerCheckRun = {
	checked: 1000,
	flagged: [1, 2].map((n) => ({
		balance: 500,
		currency: "gems",
		last: 400,
		ledger: 400,
		name: `Player ${n}`,
		userId: `sample-${n}`,
	})),
	flaggedCount: 2,
	ranAt: "2026-01-01T00:00:00.000Z",
};

function FlagRow({ flag }: { flag: LedgerCheckFlag }) {
	return (
		<li>
			<Link
				className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg p-2 text-sm outline-none hover:bg-tint focus-visible:bg-tint focus-visible:ring-2 focus-visible:ring-ring"
				href={
					`/admin/commerce/ledger/${flag.userId}?currency=${flag.currency}` as Route
				}
			>
				<span className="min-w-0 truncate font-medium">{flag.name}</span>
				<span className="flex flex-wrap items-center gap-2 tabular-nums">
					<span className="text-muted-foreground">
						{CURRENCY_LABELS[flag.currency]}{" "}
						{formatAmount(flag.currency, flag.balance)}, ledger{" "}
						{formatAmount(flag.currency, flag.ledger)}
					</span>
					<StatusPill tone="bad">{offBy(flag)}</StatusPill>
				</span>
			</Link>
		</li>
	);
}

/**
 * /admin/commerce/ledger: the nightly check of every balance against its
 * ledger, the players it flagged, and a button to run it now.
 */
export function LedgerCheckPanel() {
	const queryClient = useQueryClient();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<LedgerCheckRun>("/api/admin/ledger-check"),
		queryKey: RUN_KEY,
	});
	const run = useMutation({
		mutationFn: () => api.post<LedgerCheckRun>("/api/admin/ledger-check/run"),
		onError: (e) => toastError(e, "The check did not finish. Try again."),
		onSuccess: (result) => {
			queryClient.setQueryData(RUN_KEY, result);
			toast.success(runToast(result.flaggedCount));
		},
	});
	return (
		<Panel className="space-y-3">
			<PanelTitle
				actions={
					<Button
						disabled={run.isPending}
						onClick={() => run.mutate()}
						size="sm"
						variant="outline"
					>
						<RefreshCwIcon className={cn(run.isPending && "animate-spin")} />
						{run.isPending ? "Checking" : "Check now"}
					</Button>
				}
				hint="Runs every night. Flags players whose balance is not the sum of their ledger rows."
				icon={ScaleIcon}
				title="Balance check"
			/>
			<QueryView
				data={data}
				error={error}
				errorTitle="Couldn't load the last check"
				label="Loading the last check"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_RUN}
			>
				{(last) =>
					last.ranAt ? (
						<div className="space-y-3">
							<div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
								<div>
									<p className="text-muted-foreground text-xs">Last run</p>
									<StaffTime date={last.ranAt} />
								</div>
								<div>
									<p className="text-muted-foreground text-xs">Checked</p>
									<p className="tabular-nums">{balances(last.checked)}</p>
								</div>
								<StatusPill dot tone={last.flaggedCount === 0 ? "good" : "bad"}>
									{last.flaggedCount === 0
										? "All match"
										: `${formatNumberFull(last.flaggedCount)} do not match`}
								</StatusPill>
							</div>
							{last.flagged.length > 0 ? (
								<ul className="space-y-1">
									{last.flagged.map((flag) => (
										<FlagRow
											flag={flag}
											key={`${flag.userId}-${flag.currency}`}
										/>
									))}
								</ul>
							) : null}
							{last.flaggedCount > last.flagged.length ? (
								<p className="text-muted-foreground text-xs">
									Showing the first {formatNumberFull(last.flagged.length)}.
								</p>
							) : null}
						</div>
					) : (
						<p className="rounded-lg bg-tint p-3 text-muted-foreground text-sm">
							Not run yet. Press Check now or wait for tonight's run.
						</p>
					)
				}
			</QueryView>
		</Panel>
	);
}
