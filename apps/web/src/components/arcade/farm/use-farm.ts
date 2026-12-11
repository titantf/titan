"use client";

import { plainText } from "@hype/contracts/colour-codes";
// Titan Farm data on the client: the farm and friends queries, one mutation
// per action (each answered with the new farm, which replaces the cache) and
// the seconds since the last answer for the drip countdowns. The countdowns
// are display only: when one runs out, the farm is fetched again and the
// server decides.
import type {
	FarmCheckInResult,
	FarmFriends,
	FarmFriendWaterResult,
	FarmHarvestResult,
	FarmPlantResult,
	FarmSeedBuyResult,
	FarmState,
	FarmWaterResult,
} from "@hype/contracts/farm";
import type { FarmCropId, FarmWaterAmount } from "@hype/contracts/farm-catalog";
import { FARM_RULES, farmCrop } from "@hype/contracts/farm-catalog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

export { countdown, useSecondsSince } from "@/hooks/use-countdown";

export const FARM_KEY = ["farm"] as const;
export const FRIENDS_KEY = ["farm", "friends"] as const;

export function useFarmState(initial: FarmState) {
	return useQuery({
		initialData: initial,
		queryFn: () => api.get<FarmState>("/api/farm"),
		queryKey: FARM_KEY,
	});
}

export function useFarmFriends(enabled: boolean) {
	return useQuery({
		enabled,
		queryFn: () => api.get<FarmFriends>("/api/farm/friends"),
		queryKey: FRIENDS_KEY,
	});
}

const failureText = (error: unknown) =>
	error instanceof ApiError
		? error.message
		: "The farm could not do that. Try again.";

/** A farm action: the answer's state replaces the cached farm. */
function useFarmAction<V, R extends { state: FarmState }>(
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
			queryClient.invalidateQueries({ queryKey: FARM_KEY });
		},
		onSuccess: (result, vars) => {
			queryClient.setQueryData(FARM_KEY, result.state);
			invalidateMe();
			onDone(result, vars);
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

export function useFarmActions() {
	const queryClient = useQueryClient();
	const water = useFarmAction(
		(amount: FarmWaterAmount) =>
			api.post<FarmWaterResult>("/api/farm/water", { amount }),
		(r) =>
			toast.success(
				r.state.canHarvest
					? `Poured ${countLabel(r.poured, "drip")}. ${r.state.crop?.name} is ready to harvest.`
					: `Poured ${countLabel(r.poured, "drip")}.`
			)
	);
	const harvest = useFarmAction(
		() => api.post<FarmHarvestResult>("/api/farm/harvest"),
		(r) => toast.success(harvestNote(r), { icon: creditsToastIcon })
	);
	const plant = useFarmAction(
		(cropId: FarmCropId) =>
			api.post<FarmPlantResult>("/api/farm/plant", { cropId }),
		(r) =>
			toast.success(`Planted ${r.state.crop?.name}. Water it to make it grow.`)
	);
	const buy = useFarmAction(
		(vars: { cropId: FarmCropId; quantity: number }) =>
			api.post<FarmSeedBuyResult>("/api/farm/seeds/buy", vars),
		(r) =>
			toast.success(
				`Bought ${countLabel(r.quantity, `${farmCrop(r.cropId).name} seed`)} for ${formatCredits(r.costCents, { unit: true })}.`,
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
			toast.success(
				`Watered ${r.friend.name}'s crop with ${countLabel(r.poured, "drip")}. You got ${countLabel(r.thanks, "bonus drip")} back.`
			);
		}
	);
	return { buy, checkIn, harvest, plant, water, waterFriend };
}
