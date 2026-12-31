"use client";

import { Badge } from "@hype/ui/components/badge";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { TableRow } from "@hype/ui/components/table";
import { useInfiniteQuery } from "@tanstack/react-query";

import { StackCell } from "@/components/admin/kit/stack-table";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

import { ProductAmount } from "../panel/product-amount";
import { itemsLabel } from "../panel/view";
import type { AdminKeyPayment, Paged } from "../types";
import { PaymentActions, PlayerCell, RefundState } from "./admin-cells";
import { ADMIN_KEY, paymentsQuery } from "./admin-rules";
import { type AdminColumn, AdminTable } from "./admin-table";
import { NoteDialog } from "./note-dialog";
import { PaymentFilters, usePaymentsView } from "./order-filters";
import { useRefundAction } from "./use-admin-actions";

const COLUMNS: AdminColumn[] = [
	{ label: "Received" },
	{ label: "Player" },
	{ label: "Gave" },
	{ label: "Got" },
	{ label: "Source" },
	{ label: "Trade offer" },
	{ label: "Refund" },
	{ label: "" },
];

type PaymentsPage = Paged<AdminKeyPayment> & {
	totals: { keys: number; payments: number };
};

/** Ledger of received keys and refined: search, filters, order and the refund / dispute flag. */
export function PaymentsTab() {
	const { set, view } = usePaymentsView();
	const {
		note,
		openRefund,
		refund,
		refundFor,
		revoke,
		setNote,
		setRefundFor,
		setRevoke,
	} = useRefundAction();
	const query = paymentsQuery(view, 1);

	const payments = useInfiniteQuery({
		getNextPageParam: (last: PaymentsPage) => nextPageParam(last),
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<PaymentsPage>("/api/tradebot/admin/payments", {
				...query,
				page: pageParam,
			}),
		queryKey: [...ADMIN_KEY, "payments", query],
		// The bot adds and reverses payments while staff watch.
		refetchInterval: livePoll(20_000),
	});
	const filtered = Boolean(query.q || query.refund || query.source);
	const data = payments.data?.pages[0];
	const items = uniqueItems(payments.data?.pages, (p) => p.id);
	return (
		<div className="space-y-3">
			<PaymentFilters onChange={set} view={view} />
			{data ? (
				<p className="text-muted-foreground text-sm">
					{data.totals.payments} payments ·{" "}
					<strong className="text-foreground">{data.totals.keys}</strong> keys
					received in all (excluding refunded)
				</p>
			) : null}
			{payments.isPending ? <Skeleton className="h-64 w-full" /> : null}
			{payments.isError && !payments.data ? (
				<QueryError error={payments.error} onRetry={() => payments.refetch()} />
			) : null}
			{payments.data ? (
				<AdminTable
					columns={COLUMNS}
					empty={
						filtered
							? "No payment matches. Try another player, source or flag."
							: "No payments yet."
					}
					end={
						<InfiniteEnd
							count={items.length}
							noun="payments"
							query={payments}
							skeletonClassName="h-12 rounded-md"
						/>
					}
					rows={items.map((p) => (
						<TableRow key={p.id}>
							<StackCell className="text-muted-foreground" label="Received">
								<RelativeTime date={p.receivedAt} />
							</StackCell>
							<StackCell lead>
								<PlayerCell row={p} />
							</StackCell>
							<StackCell className="tabular-nums" label="Gave">
								{p.refined
									? itemsLabel("refined", p.refined)
									: itemsLabel("keys", p.keys)}
							</StackCell>
							<StackCell className="tabular-nums" label="Got">
								<ProductAmount
									months={p.months}
									payout={p.payout}
									product={p.product}
								/>
								{p.bonusMonth ? " +1" : ""}
							</StackCell>
							<StackCell label="Source">
								<Badge variant="outline">{p.source}</Badge>
							</StackCell>
							<StackCell className="font-mono text-xs" label="Trade offer">
								{p.tradeOfferId}
							</StackCell>
							<StackCell className="text-xs" label="Refund">
								<RefundState payment={p} />
							</StackCell>
							<StackCell className="text-right">
								<PaymentActions
									onFlag={() => openRefund(p)}
									onRevoke={() => {
										openRefund(p);
										setRevoke(true);
									}}
									payment={p}
								/>
							</StackCell>
						</TableRow>
					))}
					stack="3xl"
				/>
			) : null}
			<NoteDialog
				busy={refund.isPending}
				confirmLabel="Flag payment"
				description="Use when the items were returned to the player or the trade was reversed. Removes the payment from the donation ledger (monthly goal, top supporters, billing). This does not move any items."
				destructive
				note={note}
				noteLabel="Reason"
				onClose={() => setRefundFor(null)}
				onConfirm={() =>
					refundFor &&
					refund.mutate({ id: refundFor.id, note, revokePlus: revoke })
				}
				onNoteChange={setNote}
				open={Boolean(refundFor)}
				title="Flag payment as refunded / disputed"
			>
				<Label className="flex items-center gap-2 font-normal">
					<Checkbox
						checked={revoke}
						onCheckedChange={(v) => setRevoke(Boolean(v))}
					/>
					Also take back what this payment added
				</Label>
			</NoteDialog>
		</div>
	);
}
