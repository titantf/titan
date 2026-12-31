"use client";

import type { FlairMine } from "@hype/contracts/flair";
import { isPoseKind } from "@hype/contracts/poses";
import type {
	WardrobeEquip,
	WardrobeEquipResult,
	WardrobeResponse,
} from "@hype/contracts/wardrobe";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { WARDROBE_KEY } from "@/components/commerce/use-site-shop";
import { FLAIR_QUERY_KEY } from "@/components/flair/use-my-flair";
import { setReadFlair } from "@/components/player/player-levels";
import { api } from "@/lib/api-client";
import { instantViews, useInstantSave } from "@/lib/instant-save";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import type { Me } from "@/lib/types";

import { nowWorn } from "./state";

/** The player's own Wardrobe with these looks on; a visitor's stays. */
const wearing = (
	data: WardrobeResponse,
	equipped: WardrobeResponse["equipped"]
): WardrobeResponse => (data.owned ? { ...data, equipped } : data);

/**
 * Wear a Wardrobe item, or take one off with a null `itemId`: it shows on the
 * tap, and goes back when the save failed (#1533). The figure that
 * wears it stands on the profile and the podiums, so a saved change refreshes
 * the whole page, as a profile item's does (components/flair/use-my-flair.ts).
 * An Unusual goes on their avatar with the flair, so that is read again too. A
 * pose is drawn into it: the page does that when `Me` says so (flair/
 * avatar-redraw.tsx, #1969), and a player with a Steam picture is asked once.
 */
export function useWearWardrobe() {
	const queryClient = useQueryClient();
	const router = useRouter();
	return useInstantSave<WardrobeEquip, WardrobeEquipResult>({
		failed: () => "Your look was not changed",
		onSaved: (_result, { itemId, kind }) => {
			router.refresh();
			const me = queryClient.getQueryData<Me | null>(ME_QUERY_KEY);
			const steamId = me?.user.steamId;
			if (steamId) {
				if (itemId && isPoseKind(kind)) {
					import("@/components/flair/pose-question")
						.then(({ askFor3dAvatar }) =>
							askFor3dAvatar(queryClient, steamId, () => router.refresh())
						)
						// Only a question: the pose is on without it.
						.catch(() => undefined);
				}
				api
					.get<FlairMine>("/api/flair/mine")
					.then((flair) => {
						queryClient.setQueryData(FLAIR_QUERY_KEY, flair);
						setReadFlair(steamId, flair.equipped);
					})
					// The look is saved; the next read draws it.
					.catch(() => undefined);
			}
		},
		refresh: () => {
			queryClient.invalidateQueries();
		},
		save: (body) => api.put<WardrobeEquipResult>("/api/wardrobe/equip", body),
		scope: WARDROBE_KEY,
		views: (client) =>
			instantViews<WardrobeResponse, WardrobeEquip, WardrobeEquipResult>(
				client,
				WARDROBE_KEY,
				{
					saved: (data, _vars, { equipped }) => wearing(data, equipped),
					show: (data, change) => wearing(data, nowWorn(data.equipped, change)),
				}
			),
	});
}
