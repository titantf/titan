"use client";

// The guild page's contracts for a member (#2030): taken and claimed right
// here, not one page further. What runs and what it pays is on the Contracts
// page's Guild tab (contracts-hub/guild-picks.tsx), with the same buttons.
import type { ContractsHub } from "@hype/contracts/contracts-hub";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { type ComponentProps, useEffect, useRef } from "react";

import { MainAction } from "@/components/contracts-hub/contract-card";
import { placesFull } from "@/components/contracts-hub/contract-places";
import { guildPickOf } from "@/components/contracts-hub/hub-board";
import { useHubClock } from "@/components/contracts-hub/hub-clock";
import { displayState } from "@/components/contracts-hub/hub-model";
import { kindVars } from "@/components/contracts-hub/kind-meta";
import { HUB, useHubActions } from "@/components/contracts-hub/use-hub-actions";
import { api } from "@/lib/api-client";
import { CONTRACTS_HUB_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { GuildContractsLive } from "./guild-contracts-live";

/** Take it or claim it. A contract that runs has nothing to press here. */
function PickButton({
	contractId,
	hub,
}: {
	contractId: string;
	hub: ContractsHub;
}) {
	const router = useRouter();
	const actions = useHubActions(hub);
	const nowMs = useHubClock(Date.parse(hub.now));
	const contract = guildPickOf(hub, contractId, nowMs);
	const status = contract?.status;
	const shown = useRef(status);
	// The card's tasks and points come with the page: read it again once the
	// contract is taken or claimed.
	useEffect(() => {
		if (shown.current !== status) {
			shown.current = status;
			router.refresh();
		}
	}, [router, status]);
	if (!contract) {
		return null;
	}
	const state = displayState(contract, nowMs);
	if (state === "active" || state === "late") {
		return null;
	}
	return (
		<div style={kindVars(contract.kind)}>
			<MainAction
				actions={actions}
				contract={contract}
				full={placesFull(hub)}
				nowMs={nowMs}
				pending={actions.pending.includes(contract.id)}
				state={state}
				title={contract.name}
				viewer={hub.viewer}
			/>
		</div>
	);
}

export function MyGuildContracts(
	props: Omit<ComponentProps<typeof GuildContractsLive>, "actionOf">
) {
	const { data: hub } = useQuery({
		queryFn: () => api.get<ContractsHub>(HUB),
		queryKey: CONTRACTS_HUB_KEY,
		refetchInterval: livePoll(60_000),
	});
	return (
		<GuildContractsLive
			// Until the hub is read, the cards link to the Contracts page.
			actionOf={
				hub
					? (contractId) => <PickButton contractId={contractId} hub={hub} />
					: undefined
			}
			{...props}
		/>
	);
}
