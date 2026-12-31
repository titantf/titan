"use client";

import { LoadMore, useCursorList } from "@/components/market/use-cursor-list";
import { QueryView } from "@/components/site/query-state";

import { sampleLedger } from "./exchange-sample";
import { queryOf } from "./history-filters";
import { NoRows } from "./history-no-rows";
import { useHistoryRows } from "./history-rows-context";
import { LedgerChartPanel } from "./ledger-chart";
import { LedgerRows } from "./ledger-rows";
import type { LedgerItem } from "./types";

/** A screen of history rows. */
const SAMPLE_ROWS = sampleLedger(10);

/** The currency rows and the balance chart. */
export function WalletLedger() {
	const {
		chartCurrency,
		filtered,
		filters,
		invalidRange,
		onChartCurrency,
		scope,
	} = useHistoryRows();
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
