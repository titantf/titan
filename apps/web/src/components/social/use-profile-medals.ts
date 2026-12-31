"use client";

import type { PlayerMedals } from "@hype/contracts/medal-progress";
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import type {
	PlayerSeasonsResponse,
	SeasonsResponse,
} from "@hype/contracts/progression";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import type { MedalSources } from "@/components/inventory/medals/medal-catalog";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api-client";

import { profileMedalSources } from "./profile-medals-model";

/** Medals and seasons change slowly: a profile opened again reuses them. */
const STALE_MS = 5 * 60_000;

const enc = encodeURIComponent;

/** One read, shared by key with the other cards that make it. */
function useRead<T>(key: readonly unknown[], path: string, enabled: boolean) {
	return useQuery({
		enabled,
		queryFn: () => api.get<T>(path),
		queryKey: key,
		retry: false,
		staleTime: STALE_MS,
	});
}

/**
 * What a player's medals are worked out from, read once for everything on the
 * profile that shows them: the Medals card, the header's badge row and its
 * picker (#1430). `sources` is null until the reads are in, and stays null
 * when the medals can't be read (`failed`; private). `incomplete`: levels or
 * seasons did not load, so earned medals are missing. `levelOf` is the level
 * the player shows on a medal, if any (#1678). Neither `sources` nor `failed`
 * is set until the caller has hydrated: a card in a chunk of its own hydrates
 * after another card has the answer, and would draw what the server did not
 * (#1931).
 */
export function useProfileMedals(steamId: string, enabled = true) {
	const hydrated = useHydrated();
	const medals = useRead<PlayerMedals>(
		["medals", "players", steamId],
		`/api/medals/players/${enc(steamId)}`,
		enabled
	);
	const levels = useRead<PlayerLevelsResponse>(
		["social", "profiles", steamId, "levels"],
		`/api/social/profiles/${enc(steamId)}/levels`,
		enabled
	);
	const seasons = useRead<PlayerSeasonsResponse>(
		["progression", "seasons", "players", steamId],
		`/api/progression/seasons/players/${enc(steamId)}`,
		enabled
	);
	const overview = useRead<SeasonsResponse>(
		["seasons", "overview"],
		"/api/progression/seasons",
		enabled
	);
	const ready =
		hydrated &&
		medals.isSuccess &&
		!levels.isPending &&
		!seasons.isPending &&
		!overview.isPending;
	const sources = useMemo<MedalSources | null>(
		() =>
			ready
				? profileMedalSources({
						levels: levels.data ?? null,
						medals: medals.data ?? null,
						now: new Date(),
						seasonList: overview.data?.items ?? [],
						seasons: seasons.data ?? null,
					})
				: null,
		[ready, levels.data, medals.data, overview.data, seasons.data]
	);
	// The medals of a part that did not load are missing from `sources`.
	const parts = [levels, seasons, overview];
	const incomplete =
		sources !== null && parts.some((part) => part.isLoadingError);
	const styleLevels = medals.data?.styleLevels;
	const levelOf = useCallback(
		(medalId: string): number | null => styleLevels?.[medalId] ?? null,
		[styleLevels]
	);
	return {
		failed: hydrated && medals.isError,
		incomplete,
		levelOf,
		refetch: () => medals.refetch(),
		retryMissing: () => {
			for (const part of parts) {
				if (part.isLoadingError) {
					part.refetch();
				}
			}
		},
		sources,
	};
}
