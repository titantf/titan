"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { NativeSelect } from "@hype/ui/components/native-select";
import { DownloadIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LoadMore, useCursorList } from "@/components/market/use-cursor-list";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

import { toastError } from "../use-api-error";
import { CSV_MAX_ROWS, CSV_PAGE_SIZE, csvFileName, ledgerCsv } from "./csv";
import { sampleLedger } from "./exchange-sample";
import {
	CURRENCY_LABELS,
	isLedgerGroup,
	isWalletCurrency,
	LEDGER_GROUP_LABELS,
	LEDGER_GROUPS,
	WALLET_CURRENCIES,
} from "./ledger-format";
import { LedgerRows } from "./ledger-rows";
import type {
	CursorPage,
	LedgerGroup,
	LedgerItem,
	WalletCurrency,
} from "./types";

export interface HistoryParams {
	currency?: string;
	from?: string;
	kind?: string;
	to?: string;
}

interface Filters {
	currency: WalletCurrency | "";
	/** ISO date-time, or "" for no bound. */
	from: string;
	kind: LedgerGroup | "";
	to: string;
}

/** A screen of history rows. */
const SAMPLE_ROWS = sampleLedger(10);

const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/u;

/** A URL value to an ISO date-time: a day is that local day's start or end. */
function toIso(value: string | undefined, edge: "start" | "end"): string {
	if (!value) {
		return "";
	}
	const date = DAY_ONLY.test(value)
		? new Date(`${value}T${edge === "start" ? "00:00:00.000" : "23:59:59.999"}`)
		: new Date(value);
	return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

/** ISO date-time to the `yyyy-mm-dd` an `<input type="date">` shows (local day). */
function toDayInput(iso: string): string {
	if (!iso) {
		return "";
	}
	const d = new Date(iso);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const queryOf = (f: Filters) => ({
	currency: f.currency || undefined,
	from: f.from || undefined,
	kind: f.kind || undefined,
	to: f.to || undefined,
});

/** Every filtered row, newest first, up to the cap (CSV download). */
async function collectRows(filters: Filters) {
	const rows: LedgerItem[] = [];
	let cursor: string | null = null;
	do {
		// biome-ignore lint/performance/noAwaitInLoops: pages follow each other through the cursor
		const page: CursorPage<LedgerItem> = await api.get<CursorPage<LedgerItem>>(
			"/api/commerce/ledger",
			{
				...queryOf(filters),
				cursor: cursor ?? undefined,
				limit: CSV_PAGE_SIZE,
			}
		);
		rows.push(...page.items);
		cursor = page.nextCursor;
	} while (cursor && rows.length < CSV_MAX_ROWS);
	return { capped: Boolean(cursor), rows: rows.slice(0, CSV_MAX_ROWS) };
}

function download(text: string, name: string) {
	const url = URL.createObjectURL(
		new Blob([text], { type: "text/csv;charset=utf-8" })
	);
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
}

/** /gems/history: the player's whole wallet history with filters and CSV. */
export function HistoryView({ initial }: { initial: HistoryParams }) {
	const router = useRouter();
	const [filters, setFilters] = useState<Filters>(() => ({
		currency: isWalletCurrency(initial.currency) ? initial.currency : "",
		from: toIso(initial.from, "start"),
		kind: isLedgerGroup(initial.kind) ? initial.kind : "",
		to: toIso(initial.to, "end"),
	}));
	const [exporting, setExporting] = useState(false);
	// The date fields show the viewer's local day, which the server cannot
	// know: they are filled after mount so the first render matches the HTML.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	const { loaded, pending, query } = useCursorList<LedgerItem>({
		params: { ...queryOf(filters), limit: 50 },
		path: "/api/commerce/ledger",
		queryKey: ["commerce", "ledger", "history", filters],
	});

	const update = (patch: Partial<Filters>) => {
		const next = { ...filters, ...patch };
		setFilters(next);
		const params = new URLSearchParams();
		for (const [key, value] of Object.entries(queryOf(next))) {
			if (value) {
				params.set(key, value);
			}
		}
		const qs = params.toString();
		router.replace(`/gems/history${qs ? `?${qs}` : ""}` as Route, {
			scroll: false,
		});
	};
	const filtered = Boolean(
		filters.currency || filters.kind || filters.from || filters.to
	);
	const invalidRange = Boolean(
		filters.from && filters.to && filters.from > filters.to
	);

	const exportCsv = async () => {
		setExporting(true);
		try {
			const { capped, rows } = await collectRows(filters);
			if (rows.length === 0) {
				toast.info("There are no rows to download for these filters.");
				return;
			}
			download(ledgerCsv(rows), csvFileName(new Date()));
			toast.success(
				capped
					? `Downloaded the newest ${formatNumber(rows.length)} rows. Narrow the dates to get older ones.`
					: `Downloaded ${formatNumber(rows.length)} rows.`
			);
		} catch (error) {
			toastError(error, "Couldn't build the file. Try again.");
		} finally {
			setExporting(false);
		}
	};

	return (
		<PageContainer>
			<PageHeader
				actions={
					<>
						<Button
							disabled={exporting || invalidRange}
							onClick={exportCsv}
							variant="outline"
						>
							<DownloadIcon />
							{exporting ? "Preparing file" : "Download CSV"}
						</Button>
						<Button
							nativeButton={false}
							render={<Link href="/gems" />}
							variant="outline"
						>
							Exchange
						</Button>
					</>
				}
				description="Every change to your credits, gems, lucky coins and daily tokens, newest first. Only you can see this."
				title="Wallet history"
			/>
			<form
				className="mb-4 grid grid-cols-2 gap-3 rounded-xl bg-card p-4 md:grid-cols-[1fr_1fr_1fr_1fr_auto] md:items-end"
				onSubmit={(e) => e.preventDefault()}
			>
				<div className="space-y-1">
					<Label htmlFor="history-currency">Currency</Label>
					<NativeSelect
						id="history-currency"
						onChange={(e) =>
							update({
								currency: isWalletCurrency(e.target.value)
									? e.target.value
									: "",
							})
						}
						value={filters.currency}
					>
						<option value="">All currencies</option>
						{WALLET_CURRENCIES.map((c) => (
							<option key={c} value={c}>
								{CURRENCY_LABELS[c]}
							</option>
						))}
					</NativeSelect>
				</div>
				<div className="space-y-1">
					<Label htmlFor="history-kind">Kind</Label>
					<NativeSelect
						id="history-kind"
						onChange={(e) =>
							update({
								kind: isLedgerGroup(e.target.value) ? e.target.value : "",
							})
						}
						value={filters.kind}
					>
						<option value="">All kinds</option>
						{LEDGER_GROUPS.map((g) => (
							<option key={g} value={g}>
								{LEDGER_GROUP_LABELS[g]}
							</option>
						))}
					</NativeSelect>
				</div>
				<div className="space-y-1">
					<Label htmlFor="history-from">From</Label>
					<Input
						id="history-from"
						onChange={(e) => update({ from: toIso(e.target.value, "start") })}
						type="date"
						value={mounted ? toDayInput(filters.from) : ""}
					/>
				</div>
				<div className="space-y-1">
					<Label htmlFor="history-to">To</Label>
					<Input
						aria-describedby={invalidRange ? "history-range-error" : undefined}
						aria-invalid={invalidRange || undefined}
						id="history-to"
						onChange={(e) => update({ to: toIso(e.target.value, "end") })}
						type="date"
						value={mounted ? toDayInput(filters.to) : ""}
					/>
				</div>
				<Button
					className="col-span-2 md:col-span-1"
					disabled={!filtered}
					onClick={() => update({ currency: "", from: "", kind: "", to: "" })}
					type="button"
					variant="ghost"
				>
					Clear filters
				</Button>
				{invalidRange ? (
					<p
						className="col-span-full text-destructive text-sm"
						id="history-range-error"
						role="alert"
					>
						The start date is after the end date.
					</p>
				) : null}
			</form>
			<QueryView
				data={loaded}
				empty={
					<p className="rounded-xl bg-card px-4 py-8 text-center text-muted-foreground text-sm">
						{filtered
							? "Nothing matches these filters. Widen the dates or clear the filters."
							: "Nothing has moved in your wallets yet. Rewards, purchases, market sales, trades and conversions are listed here as they happen."}
					</p>
				}
				error={query.error}
				errorTitle="Couldn't load your history"
				isEmpty={(rows) => rows.length === 0}
				label="Loading your history"
				loading={pending}
				onRetry={() => query.refetch()}
				sample={SAMPLE_ROWS}
			>
				{(rows) => (
					<div className="space-y-3">
						<LedgerRows items={rows} />
						<LoadMore query={query} />
					</div>
				)}
			</QueryView>
		</PageContainer>
	);
}
