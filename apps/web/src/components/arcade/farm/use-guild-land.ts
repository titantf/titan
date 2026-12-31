"use client";

import type { FarmWaterAmount } from "@hype/contracts/farm-catalog";
// Guild land on the client: the map of all plots, the land of the player's
// own guild and one mutation per action. Every action is answered with the
// guild's land as it is after, which replaces the cached one. Other members
// water the same crop, so both are read again every now and then.
import type {
	GuildLandCollected,
	GuildLandMap,
	GuildLandMine,
	GuildLandPaid,
	GuildLandPlanted,
	GuildLandWatered,
} from "@hype/contracts/farm-guild-land";
import {
	type GuildCropId,
	guildCrop,
} from "@hype/contracts/farm-guild-land-rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { creditsToastIcon } from "@/components/core/credits-toast";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";
import { putAnswer, seenAt } from "@/lib/page-answer";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { FARM_KEY, failureText } from "./use-farm";

const API = "/api/farm/guild-land";
const LAND_KEY = [...FARM_KEY, "guild-land"] as const;
const MAP_KEY = [...LAND_KEY, "map"] as const;
const MINE_KEY = [...LAND_KEY, "mine"] as const;

export function useGuildLandMap(initial: GuildLandMap) {
	return useQuery({
		initialData: initial,
		initialDataUpdatedAt: seenAt(initial),
		queryFn: () => api.get<GuildLandMap>(API),
		queryKey: MAP_KEY,
		refetchInterval: livePoll(60_000),
	});
}

export function useMyGuildLand(initial: GuildLandMine) {
	return useQuery({
		initialData: initial,
		initialDataUpdatedAt: seenAt(initial),
		queryFn: () => api.get<GuildLandMine>(`${API}/mine`),
		queryKey: MINE_KEY,
		refetchInterval: livePoll(30_000),
	});
}

function useLandAction<V, R extends { state: GuildLandMine }>(
	fn: (vars: V) => Promise<R>,
	onDone: (result: R, vars: V) => void
) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: fn,
		onError: (error) => {
			toast.error(failureText(error));
			queryClient.invalidateQueries({ queryKey: LAND_KEY });
		},
		onSuccess: async (result, vars) => {
			await putAnswer(queryClient, MINE_KEY, result.state);
			queryClient.invalidateQueries({ queryKey: MAP_KEY });
			// The drips come out of the player's own tank.
			queryClient.invalidateQueries({ exact: true, queryKey: FARM_KEY });
			invalidateMe();
			onDone(result, vars);
		},
	});
}

const credits = (cents: number) => formatCredits(cents, { unit: true });

export function useGuildLandActions() {
	const buy = useLandAction(
		(vars: { number: number }) => api.post<GuildLandPaid>(`${API}/buy`, vars),
		(r, { number }) =>
			toast.success(
				`Plot ${number} is your guild's land now, for ${credits(r.costCents)}.`,
				{ icon: creditsToastIcon }
			)
	);
	const upkeep = useLandAction(
		(vars: { paidUntil: string }) =>
			api.post<GuildLandPaid>(`${API}/upkeep`, vars),
		(r) =>
			toast.success(`Paid one more week for ${credits(r.costCents)}.`, {
				icon: creditsToastIcon,
			})
	);
	const plant = useLandAction(
		(vars: { cropId: GuildCropId }) =>
			api.post<GuildLandPlanted>(`${API}/plant`, vars),
		(_, { cropId }) =>
			toast.success(
				`Planted ${guildCrop(cropId).name}. Every member can water it now.`
			)
	);
	const water = useLandAction(
		(vars: { amount: FarmWaterAmount }) =>
			api.post<GuildLandWatered>(`${API}/water`, vars),
		(r) =>
			toast.success(
				r.ripe
					? `Poured ${countLabel(r.poured, "drip")}. The crop is ripe: collect your share.`
					: `Poured ${countLabel(r.poured, "drip")}.`
			)
	);
	const collect = useLandAction<void, GuildLandCollected>(
		() => api.post<GuildLandCollected>(`${API}/collect`),
		(r) =>
			toast.success(
				`Collected ${credits(r.creditsCents)} and ${formatNumber(r.xp)} XP from your guild's land.`,
				{ icon: creditsToastIcon }
			)
	);
	return { buy, collect, plant, upkeep, water };
}
