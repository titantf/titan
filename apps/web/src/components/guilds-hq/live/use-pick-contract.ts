"use client";

import { useQueryClient } from "@tanstack/react-query";

import { useGuildAction } from "@/components/guilds/use-guild-action";
import { api } from "@/lib/api-client";
import { CONTRACTS_HUB_KEY } from "@/lib/live/query-keys";

export const guildContractsPath = (tag: string) =>
	`/api/guilds/${encodeURIComponent(tag)}/contracts`;

/**
 * Pick one of the week's contracts for the guild. The new card's button to
 * take it comes from the contracts hub, so that is read again too.
 */
export function usePickContract(tag: string, onPicked: () => void) {
	const queryClient = useQueryClient();
	return useGuildAction(
		(contractId: string) => api.post(guildContractsPath(tag), { contractId }),
		{
			onDone: () => {
				queryClient.invalidateQueries({ queryKey: CONTRACTS_HUB_KEY });
				onPicked();
			},
			success: "Contract picked.",
		}
	);
}
