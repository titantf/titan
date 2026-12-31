"use client";

import type { SupplyAdminOffer } from "@hype/contracts/supply";
import { SUPPLY_MAX_STOCK } from "@hype/contracts/supply-limits";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { useId } from "react";
import { toastError } from "@/components/commerce/use-api-error";
import { Num } from "@/components/core/num";
import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useRecordDraft } from "@/hooks/use-record-draft";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

/** Add units to an offer with counted stock: how many, and why. */
export function RestockDialog({
	offer,
	onClose,
	onDone,
}: {
	offer: SupplyAdminOffer;
	onClose: () => void;
	onDone: () => void;
}) {
	const ids = useId();
	const amountId = `${ids}-amount`;
	const reasonId = `${ids}-reason`;
	const { clearDraft, draft, setDraft } = useRecordDraft(
		"supply-restock",
		offer.id,
		() => ({ amount: "", reason: "" })
	);
	const { amount, reason } = draft;
	const drop = () => {
		clearDraft();
		onClose();
	};
	const form = useFormErrors();
	const attempt = useAttemptKey();
	const restock = useMutation({
		// Pressing again after a timeout is the same restock: units go in once.
		mutationFn: () => {
			const body = { amount: Number(amount), reason: reason.trim() };
			return api.post<SupplyAdminOffer>(
				`/api/commerce/admin/supply/offers/${offer.id}/restock`,
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			);
		},
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (saved) => {
			toast.success(
				`${saved.title}: ${formatNumber(saved.stock?.remaining ?? 0)} of ${formatNumber(saved.stock?.total ?? 0)} left`
			);
			onDone();
			drop();
		},
	});
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open
		>
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => restock.mutate(),
						() => ({
							[reasonId]:
								reason.trim().length >= MIN_REASON_LENGTH
									? null
									: "Give a reason for the audit log.",
						})
					)}
				>
					<DialogHeader>
						<DialogTitle>Restock {offer.title}</DialogTitle>
						<DialogDescription>
							<Num value={offer.stock?.remaining ?? 0} /> of{" "}
							<Num value={offer.stock?.total ?? 0} /> left. The units you add go
							on sale at once.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-1">
						<Label htmlFor={amountId}>Units to add</Label>
						<Input
							className="tabular-nums"
							id={amountId}
							max={SUPPLY_MAX_STOCK}
							min={1}
							onChange={(e) => {
								setDraft((d) => ({ ...d, amount: e.target.value }));
								form.clear(amountId);
							}}
							required
							step={1}
							type="number"
							value={amount}
							{...form.invalid(amountId)}
						/>
						{form.error(amountId)}
					</div>
					<div className="space-y-1">
						<Label htmlFor={reasonId}>Reason</Label>
						<Textarea
							id={reasonId}
							maxLength={500}
							onChange={(e) => {
								setDraft((d) => ({ ...d, reason: e.target.value }));
								form.clear(reasonId);
							}}
							rows={3}
							value={reason}
							{...form.invalid(reasonId)}
						/>
						{form.error(reasonId)}
					</div>
					<DialogFooter>
						<Button onClick={drop} type="button" variant="outline">
							Cancel
						</Button>
						<Button busy={restock.isPending} type="submit">
							Add units
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
