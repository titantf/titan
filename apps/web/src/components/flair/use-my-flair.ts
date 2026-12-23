"use client";

import type { FlairEquipResult, FlairMine } from "@hype/contracts/flair";
import type { FlairKind } from "@hype/contracts/flair-catalog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { errorMessage } from "@/components/core/use-settings";
import { setReadFlair } from "@/components/player/player-levels";
import { api } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";
import type { Me } from "@/lib/types";

export const FLAIR_QUERY_KEY = ["flair", "mine"] as const;

/**
 * Owned Flair and the equip call, shared by Loadout, the backpack and the
 * servers lobby figure. A module of its own: the lobby needs the data, not
 * the Loadout editor around it (profile-look.tsx). What is worn shows in many
 * places, so a saved change refreshes the whole page (#1525).
 */
export function useMyFlair() {
	const queryClient = useQueryClient();
	const router = useRouter();
	const mine = useQuery({
		queryFn: () => api.get<FlairMine>("/api/flair/mine"),
		queryKey: FLAIR_QUERY_KEY,
	});
	const equip = useMutation({
		mutationFn: (body: { kind: FlairKind; itemId: string | null }) =>
			api.put<FlairEquipResult>("/api/flair/equip", body),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async ({ equipped }) => {
			// A read that started before the save must not land after it.
			await queryClient.cancelQueries({ queryKey: FLAIR_QUERY_KEY });
			queryClient.setQueryData<FlairMine>(FLAIR_QUERY_KEY, (old) =>
				old ? { ...old, equipped } : old
			);
			const me = queryClient.getQueryData<Me | null>(ME_QUERY_KEY);
			if (me?.user.steamId) {
				setReadFlair(me.user.steamId, equipped);
			}
			// Posts, chat, comments and boards on this page show it at once, and so
			// do the parts drawn on the server.
			queryClient.invalidateQueries();
			router.refresh();
		},
		// One after another, so the last pick always wins.
		scope: { id: "flair-equip" },
	});
	return { equip, mine };
}
