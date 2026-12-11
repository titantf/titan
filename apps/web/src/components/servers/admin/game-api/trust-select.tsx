"use client";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import type { TrustTier } from "./types";
import { TRUST_TIERS } from "./types";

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
			<Select
				disabled={setTrust.isPending}
				onValueChange={(v) => setPendingTrust(v as TrustTier)}
				value={trust}
			>
				<SelectTrigger aria-label="Trust tier" className="w-36">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{TRUST_TIERS.map((t) => (
						<SelectItem key={t} value={t}>
							{t}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<ReasonDialog
				confirmLabel="Change trust"
				description="Trust sets which events this server may send and its value budgets."
				onConfirm={(reason) => {
					if (pendingTrust) {
						setTrust.mutate({ reason, trust: pendingTrust });
					}
				}}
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
