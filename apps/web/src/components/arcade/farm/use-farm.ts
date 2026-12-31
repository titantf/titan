"use client";

import type { ArcadePlayReward } from "@hype/contracts/arcade-play";
import { plainText } from "@hype/contracts/colour-codes";
// Titan Farm data on the client: the farm and friends queries, one mutation
// per action (each answered with the new farm, which replaces the cache) and
// the seconds since the last answer for the drip countdowns. The countdowns
// are display only: when one runs out or a new UTC day begins, the farm is
// fetched again and the server decides.
import type {
	FarmCheckInResult,
	FarmFriends,
	FarmFriendWaterResult,
	FarmHarvestResult,
	FarmIdleResult,
	FarmLandBuyResult,
	FarmPlantResult,
	FarmSeedBuyResult,
	FarmState,
	FarmWaterResult,
} from "@hype/contracts/farm";
import {
	type FarmBuildingId,
	farmBuilding,
} from "@hype/contracts/farm-buildings";
import {
	FARM_RULES,
	type FarmCropId,
	type FarmWaterAmount,
	farmCrop,
} from "@hype/contracts/farm-catalog";
import { farmSoil } from "@hype/contracts/farm-land";
import type { FarmVisit } from "@hype/contracts/farm-world";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { showPlayReward } from "@/components/arcade/play-reward";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { sendAttempt, useAttemptKeys } from "@/lib/attempt-keys";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";
import { NEWS_KEY } from "@/lib/live/query-keys";
import { putAnswer, seenAt } from "@/lib/page-answer";
import { toast } from "@/lib/toast";
import {
	askFarmAgainIn,
	type FarmQueryState,
	farmChangesIn,
} from "./farm-refetch";

export { countdown, useSecondsSince } from "@/hooks/use-countdown";

export const FARM_KEY = ["farm"] as const;
export const FRIENDS_KEY = ["farm", "friends"] as const;
export const FARM_WORLD_KEY = ["farm", "world"] as const;
/** One farm of the world, with its SteamID after it. */
export const FARM_VISIT_KEY = ["farm", "visit"] as const;

export function useFarmState(initial: FarmState) {
	return useQuery({
		initialData: initial,
		initialDataUpdatedAt: seenAt(initial),
		queryFn: () => api.get<FarmState>("/api/farm"),
		queryKey: FARM_KEY,
	});
}

/** Asks the server again when a drip timer runs out or a new UTC day begins. */
export function useFarmRefetch(
	farm: FarmState,
	query: FarmQueryState,
	elapsed: number
) {
	const queryClient = useQueryClient();
	const wait = askFarmAgainIn(farmChangesIn(farm, elapsed), query);
	useEffect(() => {
		if (wait === null) {
			return;
		}
		const timer = setTimeout(() => {
			queryClient.invalidateQueries({ exact: true, queryKey: FARM_KEY });
		}, wait);
		return () => clearTimeout(timer);
	}, [wait, queryClient]);
}

export function useFarmFriends(enabled: boolean) {
	return useQuery({
		enabled,
		queryFn: () => api.get<FarmFriends>("/api/farm/friends"),
		queryKey: FRIENDS_KEY,
	});
}

/** Another player's farm, as the page got it from the server. */
export function useFarmVisit(initial: FarmVisit) {
	const { steamId } = initial.player;
	return useQuery({
		initialData: initial,
		initialDataUpdatedAt: seenAt(initial),
		queryFn: () => api.get<FarmVisit>(`/api/farm/world/${steamId}`),
		queryKey: [...FARM_VISIT_KEY, steamId],
	});
}

export const failureText = (error: unknown) =>
	error instanceof ApiError
		? error.message
		: "The farm could not do that. Try again.";

/** A farm action: the answer's state replaces the cached farm. */
function useFarmAction<
	V,
	R extends { play?: ArcadePlayReward | null; state: FarmState },
>(fn: (vars: V) => Promise<R>, onDone: (result: R, vars: V) => void) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: fn,
		onError: (error) => {
			toast.error(failureText(error));
			queryClient.invalidateQueries({ queryKey: FARM_KEY });
		},
		onSuccess: async (result, vars) => {
			await putAnswer(queryClient, FARM_KEY, result.state);
			// The farm's "!" in the menu goes with what it was there for.
			queryClient.invalidateQueries({ queryKey: NEWS_KEY });
			invalidateMe();
			onDone(result, vars);
			showPlayReward(result.play);
		},
	});
}

/** What a harvest paid, in one sentence for the toast. */
export function harvestNote({ harvest, state }: FarmHarvestResult): string {
	const crop = farmCrop(harvest.cropId).name;
	const parts = [
		`Harvested ${crop}: ${formatCredits(harvest.creditsCents, { unit: true })} and ${formatNumber(harvest.xp)} XP.`,
	];
	if (harvest.cappedCents > 0) {
		parts.push(
			`You reached this week's farm limit of ${formatCredits(state.week.capCents, { unit: true })}.`
		);
	}
	if (harvest.seedBack) {
		parts.push(`You got a ${crop} seed back.`);
	}
	if (harvest.item) {
		parts.push(`It also dropped ${plainText(harvest.item.name)}.`);
	}
	return parts.join(" ");
}

/** What a watering did to the crop in `bed`, or to any crop, for the toast. */
export function waterNote(
	{ poured, state }: Pick<FarmWaterResult, "poured" | "state">,
	bed?: number
): string {
	const crop = state.crops.find(
		(c) => c.need === 0 && (bed === undefined || c.bed === bed)
	);
	const note = `Poured ${countLabel(poured, "drip")}.`;
	return crop ? `${note} ${crop.name} is ready to harvest.` : note;
}

/** Without a bed the server waters every crop that needs it, and picks a ripe one. */
export function useFarmActions() {
	const queryClient = useQueryClient();
	const water = useFarmAction(
		(vars: { amount: FarmWaterAmount; bed?: number }) =>
			api.post<FarmWaterResult>("/api/farm/water", vars),
		(r, { bed }) => toast.success(waterNote(r, bed))
	);
	const harvest = useFarmAction(
		(vars: { bed?: number }) =>
			api.post<FarmHarvestResult>("/api/farm/harvest", vars),
		(r) => toast.success(harvestNote(r), { icon: creditsToastIcon })
	);
	const plant = useFarmAction(
		(vars: { bed: number; cropId: FarmCropId }) =>
			api.post<FarmPlantResult>("/api/farm/plant", vars),
		(_, { cropId }) =>
			toast.success(
				`Planted ${farmCrop(cropId).name}. Water it to make it grow.`
			)
	);
	const seedKeys = useAttemptKeys();
	const buy = useFarmAction(
		(vars: { cropId: FarmCropId; quantity: number }) =>
			sendAttempt(seedKeys, vars, (init) =>
				api.post<FarmSeedBuyResult>("/api/farm/seeds/buy", vars, init)
			),
		(r) =>
			toast.success(
				`Bought ${countLabel(r.quantity, `${farmCrop(r.cropId).name} seed`)} for ${formatCredits(r.costCents, { unit: true })}.`,
				{ icon: creditsToastIcon }
			)
	);
	const land = useFarmAction(
		(vars: { bed: number }) =>
			api.post<FarmLandBuyResult>("/api/farm/land", vars),
		(r, { bed }) =>
			toast.success(
				`Bed ${bed} is yours for ${formatCredits(r.costCents, { unit: true })}.`,
				{ icon: creditsToastIcon }
			)
	);
	const building = useFarmAction(
		(vars: { building: FarmBuildingId }) =>
			api.post<FarmLandBuyResult>("/api/farm/buildings", vars),
		(r, vars) =>
			toast.success(
				`${farmBuilding(vars.building).name} built for ${formatCredits(r.costCents, { unit: true })}. Your ripe crops earn more now.`,
				{ icon: creditsToastIcon }
			)
	);
	const soil = useFarmAction(
		(vars: { bed: number; tier: number }) =>
			api.post<FarmLandBuyResult>("/api/farm/soil", vars),
		(r, { bed, tier }) =>
			toast.success(
				`Bed ${bed} has ${farmSoil(tier).name} now, for ${formatCredits(r.costCents, { unit: true })}.`,
				{ icon: creditsToastIcon }
			)
	);
	const collectIdle = useFarmAction(
		() => api.post<FarmIdleResult>("/api/farm/idle/collect"),
		(r) =>
			toast.success(
				`Collected ${formatCredits(r.creditsCents, { unit: true })} and ${formatNumber(r.xp)} XP of idle pay.`,
				{ icon: creditsToastIcon }
			)
	);
	const checkIn = useFarmAction(
		() => api.post<FarmCheckInResult>("/api/farm/check-in"),
		(r) =>
			toast.success(
				`Checked in: ${countLabel(r.drips, "bonus drip")} and ${countLabel(FARM_RULES.checkInSeeds, `${farmCrop(r.seed).name} seed`)}.`
			)
	);
	const waterFriend = useFarmAction(
		(vars: { amount: number; steamId: string }) =>
			api.post<FarmFriendWaterResult>(
				`/api/farm/friends/${vars.steamId}/water`,
				{ amount: vars.amount }
			),
		(r) => {
			queryClient.invalidateQueries({ queryKey: FRIENDS_KEY });
			queryClient.invalidateQueries({ queryKey: FARM_VISIT_KEY });
			toast.success(
				`Watered ${r.friend.name}'s crops with ${countLabel(r.poured, "drip")}. You got ${countLabel(r.thanks, "bonus drip")} back.`
			);
		}
	);
	return {
		building,
		buy,
		checkIn,
		collectIdle,
		harvest,
		land,
		plant,
		soil,
		water,
		waterFriend,
	};
}
