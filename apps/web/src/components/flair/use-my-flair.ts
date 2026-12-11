"use client";

import type { FlairEquipResult, FlairMine } from "@hype/contracts/flair";
import type { FlairKind } from "@hype/contracts/flair-catalog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { errorMessage } from "@/components/core/use-settings";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

export const FLAIR_QUERY_KEY = ["flair", "mine"] as const;

/**
 * Owned Flair and the equip call, shared by Loadout, the backpack and the
 * servers lobby figure. A module of its own: the lobby needs the data, not
 * the Loadout editor around it (profile-look.tsx).
 */
export function useMyFlair() {
	const queryClient = useQueryClient();
	const mine = useQuery({
		queryFn: () => api.get<FlairMine>("/api/flair/mine"),
		queryKey: FLAIR_QUERY_KEY,
	});
	const equip = useMutation({
		mutationFn: (body: { kind: FlairKind; itemId: string | null }) =>
			api.put<FlairEquipResult>("/api/flair/equip", body),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: ({ equipped }) => {
			queryClient.setQueryData<FlairMine>(FLAIR_QUERY_KEY, (old) =>
				old ? { ...old, equipped } : old
			);
		},
	});
	return { equip, mine };
}
