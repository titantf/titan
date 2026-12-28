"use client";

import {
	ITEM_LEDGER_GROUPS,
	type ItemLedgerRow,
	isItemLedgerGroup,
} from "@hype/contracts/item-ledger";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { DownloadIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { DownloadStatus, fileClick } from "@/components/core/file-download";
import { LoadMore, useCursorList } from "@/components/market/use-cursor-list";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { RememberedList } from "@/components/site/remembered-list";
import { SubNav } from "@/components/site/sub-nav";
import type { LedgerView } from "@/config/ledger-pages";

import { sampleLedger } from "./exchange-sample";
import {
	HistoryFilterForm,
	type HistoryFilters,
	type HistoryParams,
	queryOf,
	readFilters,
} from "./history-filters";
import { ITEM_LEDGER_SAMPLE, ItemLedgerRows } from "./item-ledger-rows";
import { LedgerChartPanel } from "./ledger-chart";
import { LedgerRows } from "./ledger-rows";
import type { LedgerCurrency, LedgerItem } from "./types";

export type { HistoryParams } from "./history-filters";

/** Whose ledger a page shows. */
export interface LedgerScope {
	/** List endpoint; the chart is `${api}/chart`, the file `${api}/csv`. */
	api: string;
	/** Text under the list when nothing has happened yet. */
	empty: string;
	/**
	 * The item ledger's page, and its text when no item has moved yet. Absent:
	 * the scope has none (the whole economy's), so there is no Items tab.
	 */
	items?: { empty: string; page: string };
	/** The page itself: the filters are written into its URL. */
	page: string;
}

/** A screen of history rows. */
const SAMPLE_ROWS = sampleLedger(10);

/** The filters as a query string with its "?", or nothing. */
function searchOf(filters: HistoryFilters): string {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(queryOf(filters))) {
		if (value) {
			params.set(key, value);
		}
	}
	const text = params.toString();
	return text ? `?${text}` : "";
}

/** What the other tab knows too; a kind it lacks is left out there. */
const SHARED_FILTERS = ["kind", "from", "to"];

function NoRows({ filtered, empty }: { filtered: boolean; empty: string }) {
	const hint = filtered ? "Widen the dates or clear the filters." : empty;
	return (
		<Empty className="bg-card">
			<EmptyHeader>
				<EmptyTitle>
					{filtered ? "No entries match these filters" : "No entries yet"}
				</EmptyTitle>
				<EmptyDescription>{hint}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

/** The currency rows and the balance chart. */
function WalletRows({
	chartCurrency,
	filters,
	filtered,
	invalidRange,
	onChartCurrency,
	scope,
}: {
	chartCurrency: LedgerCurrency;
	filters: HistoryFilters;
	filtered: boolean;
	invalidRange: boolean;
	onChartCurrency: (currency: LedgerCurrency) => void;
	scope: LedgerScope;
}) {
	const { loaded, pending, query } = useCursorList<LedgerItem>({
		params: { ...queryOf(filters), limit: 50 },
		path: scope.api,
		queryKey: ["commerce", "ledger", "history", scope.api, filters],
	});
	return (
		<>
			{invalidRange ? null : (
				<LedgerChartPanel
					currency={chartCurrency}
					from={filters.from || undefined}
					onCurrencyChange={onChartCurrency}
					path={`${scope.api}/chart`}
					to={filters.to || undefined}
				/>
			)}
			<QueryView
				data={loaded}
				empty={<NoRows empty={scope.empty} filtered={filtered} />}
				error={query.error}
				errorTitle="Couldn't load the ledger"
				isEmpty={(rows) => rows.length === 0}
				label="Loading the ledger"
				loading={pending}
				onRetry={() => query.refetch()}
				sample={SAMPLE_ROWS}
			>
				{(rows) => (
					<div className="space-y-3">
						<LedgerRows items={rows} />
						<LoadMore noun="entries" query={query} />
					</div>
				)}
			</QueryView>
		</>
	);
}

/** Every item that came in, left or was listed, from the item history. */
function ItemRows({
	ledgerApi,
	empty,
	filters,
	filtered,
}: {
	empty: string;
	ledgerApi: string;
	filters: HistoryFilters;
	filtered: boolean;
}) {
	const params = {
		from: filters.from || undefined,
		kind: isItemLedgerGroup(filters.kind) ? filters.kind : undefined,
		limit: 50,
		to: filters.to || undefined,
	};
	const { loaded, pending, query } = useCursorList<ItemLedgerRow>({
		params,
		path: `${ledgerApi}/items`,
		queryKey: ["commerce", "ledger", "items", ledgerApi, params],
	});
	return (
		<QueryView
			data={loaded}
			empty={<NoRows empty={empty} filtered={filtered} />}
			error={query.error}
			errorTitle="Couldn't load the item ledger"
			isEmpty={(rows) => rows.length === 0}
			label="Loading the item ledger"
			loading={pending}
			onRetry={() => query.refetch()}
			sample={ITEM_LEDGER_SAMPLE}
		>
			{(rows) => (
				<div className="space-y-3">
					<ItemLedgerRows items={rows} />
					<LoadMore noun="entries" query={query} />
				</div>
			)}
		</QueryView>
	);
}

/** The filters an address asks for; the item rows have no currency. */
function viewFilters(params: HistoryParams, view: LedgerView): HistoryFilters {
	const read = readFilters(params);
	return view === "items"
		? {
				...read,
				currency: "",
				kind: isItemLedgerGroup(read.kind) ? read.kind : "",
			}
		: read;
}

/**
 * One player's ledger (XP, every wallet, and items) with filters, a balance
 * chart and CSV: /bank/history for the player,
 * /admin/commerce/ledger/[userId] for staff. The items are a page of their
 * own under each (`/items`).
 */
export function HistoryView({
	actions,
	className,
	description,
	initial,
	notice,
	scope,
	title,
	view = "wallet",
}: {
	/** Header buttons after "Download CSV". */
	actions?: ReactNode;
	className?: string;
	description: ReactNode;
	initial: HistoryParams;
	/** Shown under the header, above the filters (staff: the balance check). */
	notice?: ReactNode;
	scope: LedgerScope;
	title: ReactNode;
	view?: LedgerView;
}) {
	const router = useRouter();
	const { items } = scope;
	const [filters, setFilters] = useState(() => viewFilters(initial, view));
	const [chartCurrency, setChartCurrency] = useState<LedgerCurrency>(
		() => filters.currency || "credits"
	);

	const update = (patch: Partial<HistoryFilters>) => {
		if (patch.currency) {
			setChartCurrency(patch.currency);
		}
		const next = { ...filters, ...patch };
		setFilters(next);
		const page = view === "items" && items ? items.page : scope.page;
		router.replace(`${page}${searchOf(next)}` as Route, {
			scroll: false,
		});
	};
	/** The view of an address: the kept filters, or none (#1623). */
	const show = (href: string) => {
		const params = new URL(href, window.location.origin).searchParams;
		const next = viewFilters(Object.fromEntries(params), view);
		setFilters(next);
		if (next.currency) {
			setChartCurrency(next.currency);
		}
		router.replace(href as Route, { scroll: false });
	};
	const filtered = Boolean(
		(view === "wallet" && filters.currency) ||
			filters.kind ||
			filters.from ||
			filters.to
	);
	const invalidRange = Boolean(
		filters.from && filters.to && filters.from > filters.to
	);
	// The server makes the file, so it does not end with this page (#1721).
	const csv =
		view === "wallet" && !invalidRange
			? { href: `${scope.api}/csv${searchOf(filters)}`, label: "the CSV file" }
			: null;

	return (
		<PageContainer className={className}>
			<PageHeader
				actions={
					<>
						{csv ? (
							<Button
								nativeButton={false}
								onClick={fileClick(csv)}
								render={<a download href={csv.href} />}
								variant="outline"
							>
								<DownloadIcon />
								Download CSV
							</Button>
						) : null}
						{view === "wallet" && invalidRange ? (
							<Button disabled variant="outline">
								<DownloadIcon />
								Download CSV
							</Button>
						) : null}
						{actions}
					</>
				}
				description={description}
				title={title}
			/>
			{csv ? (
				<DownloadStatus
					className="mb-4 md:max-w-md"
					file={csv}
					waitingText="Reading the entries"
				/>
			) : null}
			{notice}
			{items ? (
				<SubNav
					className="mb-4"
					items={[
						{ exact: true, href: scope.page, title: "Currencies" },
						{ href: items.page, title: "Items" },
					]}
					keepQuery={SHARED_FILTERS}
					label="Ledger"
					scroll={false}
				/>
			) : null}
			<RememberedList
				choices={view === "items" ? "kind" : "currency kind"}
				go={show}
				linkedBy="from to"
				name={view === "items" ? "ledger-items" : "ledger"}
			>
				<HistoryFilterForm
					currencies={view === "wallet"}
					filters={filters}
					invalidRange={invalidRange}
					kinds={view === "items" ? ITEM_LEDGER_GROUPS : undefined}
					onChange={update}
				/>
				{view === "items" && items ? (
					<ItemRows
						empty={items.empty}
						filtered={filtered}
						filters={filters}
						ledgerApi={scope.api}
					/>
				) : (
					<WalletRows
						chartCurrency={chartCurrency}
						filtered={filtered}
						filters={filters}
						invalidRange={invalidRange}
						onChartCurrency={setChartCurrency}
						scope={scope}
					/>
				)}
			</RememberedList>
		</PageContainer>
	);
}
