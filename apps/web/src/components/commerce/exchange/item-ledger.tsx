"use client";

import {
	type ItemLedgerRow,
	isItemLedgerGroup,
} from "@hype/contracts/item-ledger";

import { LoadMore, useCursorList } from "@/components/market/use-cursor-list";
import { QueryView } from "@/components/site/query-state";

import { NoRows } from "./history-no-rows";
import { useHistoryRows } from "./history-rows-context";
import { ITEM_LEDGER_SAMPLE, ItemLedgerRows } from "./item-ledger-rows";

/** Every item that came in, left or was listed, from the item history. */
export function ItemLedger() {
	const { filtered, filters, scope } = useHistoryRows();
	const params = {
		from: filters.from || undefined,
		kind: isItemLedgerGroup(filters.kind) ? filters.kind : undefined,
		limit: 50,
		to: filters.to || undefined,
	};
	const { loaded, pending, query } = useCursorList<ItemLedgerRow>({
		params,
		path: `${scope.api}/items`,
		queryKey: ["commerce", "ledger", "items", scope.api, params],
	});
	return (
		<QueryView
			data={loaded}
			empty={
				<NoRows empty={scope.items?.empty ?? scope.empty} filtered={filtered} />
			}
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
