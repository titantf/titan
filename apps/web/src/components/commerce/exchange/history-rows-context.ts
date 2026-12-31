"use client";

import { createContext, use } from "react";

import type { HistoryFilters } from "./history-filters";
import type { LedgerCurrency } from "./types";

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

/** What the rows of a ledger page read from the page around them. */
export interface HistoryRows {
	chartCurrency: LedgerCurrency;
	filtered: boolean;
	filters: HistoryFilters;
	invalidRange: boolean;
	onChartCurrency: (currency: LedgerCurrency) => void;
	scope: LedgerScope;
}

export const HistoryRowsContext = createContext<HistoryRows | null>(null);

export function useHistoryRows(): HistoryRows {
	const rows = use(HistoryRowsContext);
	if (!rows) {
		throw new Error("The rows of a ledger need a HistoryView around them");
	}
	return rows;
}
