"use client";

import { Badge } from "@hype/ui/components/badge";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { TableCell, TableRow } from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";

import type { AdminKeyPayment, Paged } from "../types";
import { PaymentActions, PlayerCell, RefundState } from "./admin-cells";
import { ADMIN_KEY } from "./admin-rules";
import type { AdminColumn } from "./admin-table";
import { AdminTable } from "./admin-table";
import { NoteDialog } from "./note-dialog";
import { useRefundAction } from "./use-admin-actions";

const COLUMNS: AdminColumn[] = [
	{ label: "Received" },
	{ label: "Player" },
	{ label: "Keys", numeric: true },
	{ label: "Months", numeric: true },
	{ label: "Source" },
	{ label: "Trade offer" },
	{ label: "Refund" },
	{ label: "" },
];

/** Ledger of received keys with the refund / dispute flag. */
export function PaymentsTab() {
	const [page, setPage] = useState(1);
	const { note, refund, refundFor, revoke, setNote, setRefundFor, setRevoke } =
		useRefundAction();

	const payments = useQuery({
		queryFn: () =>
			api.get<
				Paged<AdminKeyPayment> & { totals: { keys: number; payments: number } }
			>("/api/tradebot/admin/payments", { limit: 50, page }),
		queryKey: [...ADMIN_KEY, "payments", page],
	});

	if (payments.isPending) {
		return <Skeleton className="h-64 w-full" />;
	}
	const { data } = payments;
	return (
		<div className="space-y-3">
			<p className="text-muted-foreground text-sm">
				{data?.totals.payments ?? 0} payments ·{" "}
				<strong className="text-foreground">{data?.totals.keys ?? 0}</strong>{" "}
				keys received (excluding refunded)
			</p>
			<AdminTable
				columns={COLUMNS}
				empty="No key payments yet."
				onPage={setPage}
				page={data?.page ?? 1}
				pages={data?.pages ?? 1}
				rows={(data?.items ?? []).map((p) => (
					<TableRow key={p.id}>
						<TableCell className="text-muted-foreground">
							<RelativeTime date={p.receivedAt} />
						</TableCell>
						<TableCell>
							<PlayerCell row={p} />
						</TableCell>
						<TableCell className="text-right">{p.keys}</TableCell>
						<TableCell className="text-right">
							{p.months}
							{p.bonusMonth ? " +1" : ""}
						</TableCell>
						<TableCell>
							<Badge variant="outline">{p.source}</Badge>
						</TableCell>
						<TableCell className="font-mono text-xs">
							{p.tradeOfferId}
						</TableCell>
						<TableCell className="text-xs">
							<RefundState payment={p} />
						</TableCell>
						<TableCell className="text-right">
							<PaymentActions
								onFlag={() => setRefundFor(p)}
								onRevoke={() => {
									setRevoke(true);
									setRefundFor(p);
								}}
								payment={p}
							/>
						</TableCell>
					</TableRow>
				))}
			/>
			<NoteDialog
				confirmLabel="Flag payment"
				description="Use when keys were returned to the player or the trade was reversed. Removes the payment from the donation ledger (monthly goal, top supporters, billing). This does not move any items."
				destructive
				disabled={refund.isPending}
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
					Also remove the Titan+ time this payment granted
				</Label>
			</NoteDialog>
		</div>
	);
}
