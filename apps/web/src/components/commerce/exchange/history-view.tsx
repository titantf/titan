"use client";

import {
	ITEM_LEDGER_GROUPS,
	isItemLedgerGroup,
} from "@hype/contracts/item-ledger";
import { Button } from "@hype/ui/components/button";
import { DownloadIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ReactNode, useMemo, useState } from "react";
import { DownloadStatus, fileClick } from "@/components/core/file-download";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { SubNav } from "@/components/site/sub-nav";
import type { LedgerView } from "@/config/ledger-pages";

import {
	HistoryFilterForm,
	type HistoryFilters,
	type HistoryParams,
	queryOf,
	readFilters,
} from "./history-filters";
import { HistoryRowsContext, type LedgerScope } from "./history-rows-context";
import type { LedgerCurrency } from "./types";

export type { HistoryParams } from "./history-filters";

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
	children,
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
	/**
	 * `WalletLedger` or `ItemLedger`, from the page. A page loads the code of
	 * its own rows only.
	 */
	children: ReactNode;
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
	const rows = useMemo(
		() => ({
			chartCurrency,
			filtered,
			filters,
			invalidRange,
			onChartCurrency: setChartCurrency,
			scope,
		}),
		[chartCurrency, filtered, filters, invalidRange, scope]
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
				<HistoryRowsContext value={rows}>{children}</HistoryRowsContext>
			</RememberedList>
		</PageContainer>
	);
}
