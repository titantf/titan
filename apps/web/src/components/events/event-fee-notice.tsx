import { Skeleton } from "@hype/ui/components/skeleton";
import { GetCurrencyButton } from "@/components/commerce/swap/get-currency-button";
import { CurrencyText } from "@/components/core/currency-amount";
import { QueryError } from "@/components/site/query-state";
import { formatNumber } from "@/lib/format";
import type { Keep } from "@/lib/kept-choices";

import type { useEventFee } from "./use-event-fee";

/** What a new event costs, what the player has, and when the gems come back. */
export function EventFeeNotice({
	fee: { balance, paid, query },
	keep,
}: {
	fee: ReturnType<typeof useEventFee>;
	/** The form, kept while the player gets the gems. */
	keep: Keep;
}) {
	if (!paid) {
		return null;
	}
	if (query.isPending) {
		return <Skeleton className="h-28 rounded-2xl" />;
	}
	if (!query.data) {
		return (
			<QueryError
				className="bg-card"
				error={query.error}
				onRetry={query.refetch}
				title="Couldn't load the price of an event"
			/>
		);
	}
	const { gems } = query.data;
	if (gems === 0) {
		return null;
	}
	const short = gems - balance;
	return (
		<div className="space-y-1 rounded-2xl bg-card p-4 text-sm">
			<p className="font-semibold text-base">
				<CurrencyText>{`Creating this event costs ${formatNumber(gems)} gems`}</CurrencyText>
			</p>
			{short > 0 ? (
				<div className="flex flex-wrap items-center justify-between gap-2">
					<p className="font-medium text-destructive">
						<CurrencyText>{`You have ${formatNumber(balance)} gems. You need ${formatNumber(short)} more gems to create it.`}</CurrencyText>
					</p>
					<GetCurrencyButton amount={short} currency="gems" keep={keep} />
				</div>
			) : (
				<p>
					<CurrencyText>{`You have ${formatNumber(balance)} gems.`}</CurrencyText>
				</p>
			)}
			<p className="text-muted-foreground">
				If staff reject your new event, you get all your gems back. Once it was
				approved, or if you delete it yourself, you don't.
			</p>
		</div>
	);
}
