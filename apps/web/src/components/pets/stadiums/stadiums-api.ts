"use client";

// The requests of one pet stadium (#3613). Every write answers the stadium as it
// is after it, which goes straight onto the page.
import type { PetFoodKey } from "@hype/contracts/pets/care";
import type {
	StadiumChallengeRequest,
	StadiumChallengeResponse,
	StadiumDetail,
	StadiumPetRequest,
} from "@hype/contracts/pets/stadiums-api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { useInvalidateInventory } from "@/components/inventory/hooks";
import { api } from "@/lib/api-client";
import { seenAt } from "@/lib/page-answer";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { PETS_KEY, usePetWrite } from "../pet-api";

const pathOf = (map: string): string =>
	`/api/pets/stadiums/${encodeURIComponent(map)}`;

const keyOf = (map: string) => [...PETS_KEY, "stadium", map] as const;

export const useStadium = (initial: StadiumDetail) =>
	useQuery({
		initialData: initial,
		initialDataUpdatedAt: seenAt(initial),
		queryFn: () => api.get<StadiumDetail>(pathOf(initial.map)),
		queryKey: keyOf(initial.map),
		refetchInterval: livePoll(60_000),
	});

/**
 * Puts the new state on the page, then reads the player's pets again. The
 * router drops the pages it keeps, so that Back to the list shows it too.
 */
function useShowStadium(map: string) {
	const client = useQueryClient();
	const refresh = useInvalidateInventory();
	const router = useRouter();
	return (stadium: StadiumDetail) => {
		client.setQueryData<StadiumDetail>(keyOf(map), stadium);
		refresh();
		router.refresh();
	};
}

export function usePlacePet(map: string) {
	const show = useShowStadium(map);
	return usePetWrite<StadiumPetRequest, StadiumDetail>(
		"stadium",
		(body, options) =>
			api.post<StadiumDetail>(`${pathOf(map)}/pets`, body, options),
		(stadium) => {
			toast.success("Your pet guards the stadium");
			show(stadium);
		}
	);
}

export function useChallenge(
	map: string,
	onFought: (answer: StadiumChallengeResponse) => void
) {
	const show = useShowStadium(map);
	return usePetWrite<StadiumChallengeRequest, StadiumChallengeResponse>(
		"stadium",
		(body, options) =>
			api.post<StadiumChallengeResponse>(
				`${pathOf(map)}/challenge`,
				body,
				options
			),
		(answer) => {
			onFought(answer);
			show(answer.stadium);
		}
	);
}

export function useFeedDefender(map: string) {
	const show = useShowStadium(map);
	return usePetWrite<{ food: PetFoodKey }, StadiumDetail>(
		"stadium",
		(body, options) =>
			api.post<StadiumDetail>(`${pathOf(map)}/feed`, body, options),
		(stadium) => {
			toast.success("Your pet has eaten");
			show(stadium);
		}
	);
}

export function useCallPetBack(map: string) {
	const show = useShowStadium(map);
	return usePetWrite<Record<string, never>, StadiumDetail>(
		"stadium",
		(body, options) =>
			api.post<StadiumDetail>(`${pathOf(map)}/call-back`, body, options),
		(stadium) => {
			toast.success("Your pet is home");
			show(stadium);
		}
	);
}
