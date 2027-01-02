"use client";

// The requests of pet expeditions (#3612). The key is below the player's pets:
// anything that changes the inventory reads the trips again.
import type {
	CallBackExpeditionResponse,
	CollectExpeditionResponse,
	ExpeditionsResponse,
	SendPetsRequest,
	SendPetsResponse,
} from "@hype/contracts/pets/expeditions-api";
import { useQuery } from "@tanstack/react-query";

import { useInvalidateInventory } from "@/components/inventory/hooks";
import { api } from "@/lib/api-client";
import { seenAt } from "@/lib/page-answer";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { PETS_KEY, usePetWrite } from "../pet-api";
import { showTripResult } from "./trip-results";

export const EXPEDITIONS_KEY = [...PETS_KEY, "expeditions"] as const;

const PATH = "/api/pets/expeditions";
/** How often a trip that is out is read again: play on its map shortens it. */
const FOLLOW_MS = 60_000;

export const useExpeditions = (initial: ExpeditionsResponse | undefined) =>
	useQuery({
		initialData: initial,
		initialDataUpdatedAt: initial && seenAt(initial),
		queryFn: () => api.get<ExpeditionsResponse>(PATH),
		queryKey: EXPEDITIONS_KEY,
		refetchInterval: livePoll<ExpeditionsResponse>((data) =>
			data?.trips?.some(({ result }) => !result) ? FOLLOW_MS : false
		),
	});

export function useSendPets(onSent: () => void) {
	const refresh = useInvalidateInventory();
	return usePetWrite<SendPetsRequest, SendPetsResponse>(
		"expedition",
		(body, options) => api.post<SendPetsResponse>(PATH, body, options),
		() => {
			toast.success("Your pets are on their way");
			onSent();
			refresh();
		}
	);
}

/** The window with what they found opens by itself. */
export function useCollectTrip(onCollected?: () => void) {
	const refresh = useInvalidateInventory();
	return usePetWrite<{ tripId: string }, CollectExpeditionResponse>(
		"expedition",
		({ tripId }, options) =>
			api.post<CollectExpeditionResponse>(
				`${PATH}/${tripId}/collect`,
				{},
				options
			),
		({ trip }) => {
			showTripResult(trip);
			onCollected?.();
			refresh();
		}
	);
}

/** The pets of a collected trip leave again: same map, same hours. */
export function useSendAgain(onSent: () => void) {
	const refresh = useInvalidateInventory();
	return usePetWrite<{ tripId: string }, SendPetsResponse>(
		"expedition",
		({ tripId }, options) =>
			api.post<SendPetsResponse>(`${PATH}/${tripId}/again`, {}, options),
		() => {
			toast.success("Your pets are on their way");
			onSent();
			refresh();
		}
	);
}

export function useCallBackTrip() {
	const refresh = useInvalidateInventory();
	return usePetWrite<{ tripId: string }, CallBackExpeditionResponse>(
		"expedition",
		({ tripId }, options) =>
			api.post<CallBackExpeditionResponse>(
				`${PATH}/${tripId}/call-back`,
				{},
				options
			),
		() => {
			toast.success("Your pets are home");
			refresh();
		}
	);
}
