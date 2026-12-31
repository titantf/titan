"use client";

import { OptionSelect } from "@hype/ui/components/option-select";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { titleCase } from "../../utils";
import { TRUST_TIERS, type TrustTier } from "./types";

/**
 * The server's trust tier. Picking a tier asks for a reason first; the tier
 * is saved only when the reason is confirmed.
 */
export function TrustSelect({
	onSaved,
	serverId,
	trust,
}: {
	onSaved: () => void;
	serverId: string;
	trust: TrustTier;
}) {
	// Tier picked in the select, waiting for a reason.
	const [pendingTrust, setPendingTrust] = useState<TrustTier | null>(null);
	const setTrust = useMutation({
		mutationFn: (v: { reason: string; trust: TrustTier }) =>
			api.post(`/api/game/v1/admin/servers/${serverId}/trust`, v),
		onSuccess: () => {
			toast.success("Trust tier saved");
			onSaved();
		},
	});
	return (
		<>
			<OptionSelect
				aria-label="Trust tier"
				className="w-36"
				disabled={setTrust.isPending}
				onValueChange={setPendingTrust}
				options={TRUST_TIERS.map((tier) => ({
					label: titleCase(tier),
					value: tier,
				}))}
				value={trust}
			/>
			<ReasonDialog
				confirmLabel="Change trust"
				description="Trust sets which events this server may send and its value budgets."
				onConfirm={(reason) =>
					pendingTrust
						? setTrust.mutateAsync({ reason, trust: pendingTrust })
						: undefined
				}
				onOpenChange={(open) => {
					if (!open) {
						setPendingTrust(null);
					}
				}}
				open={pendingTrust !== null}
				title={`Change trust to ${pendingTrust ?? ""}?`}
			/>
		</>
	);
}
