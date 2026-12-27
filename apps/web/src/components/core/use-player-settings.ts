"use client";

import type {
	PlayerSettingKey,
	PlayerSettingsPatch,
	PlayerSettingsResponse,
} from "@hype/contracts/player-settings";
import {
	useMutation,
	useMutationState,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";

import { api } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

import { errorMessage, SETTINGS_QUERY_KEY } from "./use-settings";

const PATH = "/api/core/player-settings";
export const PLAYER_SETTINGS_KEY = ["core", "player-settings"] as const;
const SAVE_KEY = [...PLAYER_SETTINGS_KEY, "save"] as const;

/**
 * Chests and eggs that open by themselves (#2281) ask the 18+ question first.
 * Its code loads only then: every page of the site has this file in it.
 */
async function savePatch(patch: PlayerSettingsPatch) {
	const save = () => api.patch<PlayerSettingsResponse>(PATH, patch);
	if (!(patch.autoOpenChests || patch.autoHatchEggs)) {
		return save();
	}
	const { withAdultCheck } = await import("@/components/age/adult-check");
	return withAdultCheck(save, "arcade");
}

/** The account's settings with the changes still being saved on top. */
export function withPending(
	data: PlayerSettingsResponse,
	pending: readonly PlayerSettingsPatch[]
): PlayerSettingsResponse {
	return pending.length === 0
		? data
		: { ...data, values: Object.assign({}, data.values, ...pending) };
}

/**
 * The player's settings of the shared list. A change shows at once: what is
 * still being saved lies on top of the account's values, and falls off again
 * by itself when the save fails. `onFocus`: ask again when the player comes
 * back to the tab, so a change made in game or in the launcher shows.
 * `enabled`: off for a visitor, who has no settings.
 */
export function usePlayerSettings({ enabled = true, onFocus = false } = {}) {
	const { data, error, isPending, refetch } = useQuery({
		enabled,
		queryFn: () => api.get<PlayerSettingsResponse>(PATH),
		queryKey: PLAYER_SETTINGS_KEY,
		refetchOnWindowFocus: onFocus ? "always" : false,
	});
	const pending = useMutationState({
		filters: { mutationKey: SAVE_KEY, status: "pending" },
		select: (mutation) => mutation.state.variables as PlayerSettingsPatch,
	});
	return {
		data: data && withPending(data, pending),
		error,
		isPending,
		refetch,
	};
}

/**
 * `PATCH /api/core/player-settings`. Saves run one after another, so the last
 * change always wins; a refused change saves nothing.
 */
export function useSavePlayerSettings() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: savePatch,
		mutationKey: SAVE_KEY,
		onError: (error) => {
			// The player closed the 18+ question: that needs no message.
			if (error.name !== "AdultGateClosed") {
				toast.error(errorMessage(error));
			}
			// Perhaps Titan+ or a role ended: show what is locked now.
			queryClient.invalidateQueries({ queryKey: PLAYER_SETTINGS_KEY });
		},
		onSuccess: async (saved) => {
			// A read that started before the save must not land after it.
			await queryClient.cancelQueries({ queryKey: PLAYER_SETTINGS_KEY });
			queryClient.setQueryData(PLAYER_SETTINGS_KEY, saved);
			// The name colour and privacy show elsewhere on the site too.
			queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY });
			queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
		},
		scope: { id: "player-settings" },
	});
}

/** The newest save of any of these settings since this component is on screen. */
export function useLastSave(keys: readonly PlayerSettingKey[]) {
	const [since] = useState(() => Date.now());
	const saves = useMutationState({
		filters: { mutationKey: SAVE_KEY },
		select: ({ state }) => ({
			at: state.submittedAt,
			error: state.error,
			patch: (state.variables ?? {}) as PlayerSettingsPatch,
			status: state.status,
		}),
	});
	return saves.findLast(
		({ at, patch }) => at >= since && keys.some((key) => key in patch)
	);
}
