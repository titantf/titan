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
import { formatCreditsFull } from "@/lib/format";
import { seenAt } from "@/lib/page-answer";
import { toast } from "@/lib/toast";

import { PETS_KEY, usePetWrite } from "../pet-api";

const PATH = "/api/pets/expeditions";

export const useExpeditions = (initial: ExpeditionsResponse | undefined) =>
	useQuery({
		initialData: initial,
		initialDataUpdatedAt: initial && seenAt(initial),
		queryFn: () => api.get<ExpeditionsResponse>(PATH),
		queryKey: [...PETS_KEY, "expeditions"],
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

export function useCollectTrip() {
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
			toast.success(
				`You got ${formatCreditsFull(trip.result?.credits ?? 0)}. Your pets are home`
			);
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
