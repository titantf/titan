"use client";

import type { ContractsHub, HubContract } from "@hype/contracts/contracts-hub";

import { ClaimButton } from "@/components/contracts-hub/claim-button";
import { useHubActions } from "@/components/contracts-hub/use-hub-actions";
import { useT } from "@/i18n/provider";

/** Claims a finished contract right on the home page (#2030). */
export function ClaimTracked({
	contract,
	hub,
	name,
}: {
	contract: HubContract;
	hub: ContractsHub;
	name: string;
}) {
	const t = useT();
	const { onClaim, pending } = useHubActions(hub);
	return (
		<ClaimButton
			aria-label={t("Claim {name}", { name })}
			busy={pending.includes(contract.id)}
			className="shrink-0 bg-success text-background hover:bg-success/90"
			contracts={[contract]}
			nowMs={Date.parse(hub.now)}
			onClaim={onClaim}
			size="sm"
		>
			{t("Claim")}
		</ClaimButton>
	);
}
