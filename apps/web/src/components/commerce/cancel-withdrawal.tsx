"use client";

// Cancel a gem withdrawal that still waits in the staff queue (#209). The
// server refunds the gems once, so a second click or tab gets the same answer.
import type { WithdrawalCancelResult } from "@hype/contracts/exchange-hub";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ConfirmButton } from "@/components/core/confirm-button";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";
import { toastError } from "./use-api-error";

export function CancelWithdrawalButton({ orderId }: { orderId: string }) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const cancel = useMutation({
		mutationFn: () =>
			api.post<WithdrawalCancelResult>(
				`/api/commerce/exchange/orders/${orderId}/cancel`
			),
		onError: (e) => {
			toastError(e);
			// Staff took it, or another tab cancelled it: show that (#2222).
			queryClient.invalidateQueries({ queryKey: ["commerce"] });
		},
		onSuccess: (res) => {
			toast.success(
				res.refundedGems > 0
					? `Withdrawal cancelled, ${countLabel(res.refundedGems, "gem")} ${res.refundedGems === 1 ? "is" : "are"} back in your wallet`
					: "Withdrawal cancelled"
			);
			queryClient.invalidateQueries({ queryKey: ["commerce"] });
			invalidateMe();
		},
	});
	return (
		<ConfirmButton
			busy={cancel.isPending}
			confirmLabel="Cancel withdrawal"
			description="Staff haven't started on it yet, so your gems come straight back."
			destructive
			onConfirm={() => cancel.mutate()}
			size="xs"
			title="Cancel this withdrawal?"
			variant="outline"
		>
			{cancel.isPending ? "Cancelling…" : "Cancel"}
		</ConfirmButton>
	);
}
