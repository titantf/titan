"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Button } from "@hype/ui/components/button";

import { ReasonDialog } from "@/components/core/reason-dialog";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { roleOf } from "@/lib/staff-role";

import { useAdminMutation } from "./use-admin-actions";

const nothingToReset = () => undefined;

/** Root only: clears all a player still owes in one currency. */
export function SettleDebt({
	currency,
	userId,
}: {
	currency: "credits" | "gems";
	userId: string;
}) {
	const { data: me } = useMe();
	const settle = useAdminMutation(
		(reason: string, idempotencyKey) =>
			api.post(
				"/api/tradebot/admin/payouts/debts/settle",
				{ currency, reason, userId },
				{ idempotencyKey }
			),
		"Debt cleared",
		nothingToReset
	);
	if (!hasRole(roleOf(me), "root")) {
		return null;
	}
	return (
		<ReasonDialog
			confirmLabel="Clear debt"
			description={`Clears everything this player still owes in ${currency}, also from other payments. Their balance does not change, and the debt no longer counts against withdrawals.`}
			destructive
			onConfirm={(reason) => settle.mutateAsync(reason)}
			title={`Clear what this player owes in ${currency}?`}
			trigger={<Button busy={settle.isPending} size="sm" variant="outline" />}
		>
			Clear {currency} debt
		</ReasonDialog>
	);
}
