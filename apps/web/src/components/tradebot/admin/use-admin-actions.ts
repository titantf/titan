"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { AdminKeyOrder, AdminKeyPayment } from "../types";
import { ADMIN_KEY } from "./admin-rules";

const errorToast = (error: unknown) =>
	toast.error(error instanceof ApiError ? error.message : "Request failed");

/** Staff POST: toasts the outcome, runs `reset` and refreshes both tabs on success. */
function useAdminMutation<TInput>(
	mutationFn: (input: TInput) => Promise<unknown>,
	success: string,
	reset: () => void
) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn,
		onError: errorToast,
		onSuccess: () => {
			toast.success(success);
			reset();
			queryClient.invalidateQueries({ queryKey: ADMIN_KEY });
		},
	});
}

/**
 * Manual fulfil and close of an order. Both dialogs share one note (and the
 * offer id of a fulfil); a success clears them and closes either dialog.
 */
export function useOrderActions() {
	const [fulfilFor, setFulfilFor] = useState<AdminKeyOrder | null>(null);
	const [failFor, setFailFor] = useState<AdminKeyOrder | null>(null);
	const [note, setNote] = useState("");
	const [offerId, setOfferId] = useState("");
	const reset = () => {
		setFulfilFor(null);
		setFailFor(null);
		setNote("");
		setOfferId("");
	};

	const fulfil = useAdminMutation(
		(input: { id: string; note: string; tradeOfferId: string }) =>
			api.post(`/api/tradebot/admin/orders/${input.id}/fulfil`, {
				note: input.note,
				...(input.tradeOfferId ? { tradeOfferId: input.tradeOfferId } : {}),
			}),
		"Order fulfilled — Titan+ granted",
		reset
	);

	const fail = useAdminMutation(
		(input: { id: string; note: string }) =>
			api.post(`/api/tradebot/admin/orders/${input.id}/fail`, {
				note: input.note,
			}),
		"Order closed",
		reset
	);

	return {
		fail,
		failFor,
		fulfil,
		fulfilFor,
		note,
		offerId,
		setFailFor,
		setFulfilFor,
		setNote,
		setOfferId,
	};
}

/** Flagging a payment as refunded, optionally revoking the Titan+ it granted. */
export function useRefundAction() {
	const [refundFor, setRefundFor] = useState<AdminKeyPayment | null>(null);
	const [note, setNote] = useState("");
	const [revoke, setRevoke] = useState(true);

	const refund = useAdminMutation(
		(input: { id: string; note: string; revokePlus: boolean }) =>
			api.post(`/api/tradebot/admin/payments/${input.id}/refund`, {
				note: input.note,
				revokePlus: input.revokePlus,
			}),
		"Payment flagged",
		() => {
			setRefundFor(null);
			setNote("");
		}
	);

	return { note, refund, refundFor, revoke, setNote, setRefundFor, setRevoke };
}
