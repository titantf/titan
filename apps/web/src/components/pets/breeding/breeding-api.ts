"use client";

// The requests of breeding (#2017). The keys are below the player's pets:
// feeding one, or anything else that changes the inventory, reads them again.
import type {
	BreedPetsRequest,
	BreedPetsResponse,
	HatchBredEggResponse,
	PetBreedingOddsResponse,
	PetBreedingResponse,
	PetPartnersResponse,
} from "@hype/contracts/pets/breeding-api";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { withAdultCheck } from "@/components/age/adult-check";
import { useInvalidateInventory } from "@/components/inventory/hooks";
import { api } from "@/lib/api-client";
import { seenAt } from "@/lib/page-answer";
import { toast } from "@/lib/toast";

import { PETS_KEY, usePetWrite } from "../pet-api";

const BREEDING_KEY = [...PETS_KEY, "breeding"] as const;

/** The egg that waits, if there is one. */
export const useBredEgg = (
	initial: PetBreedingResponse | undefined,
	enabled: boolean
) =>
	useQuery({
		enabled,
		initialData: initial,
		initialDataUpdatedAt: initial && seenAt(initial),
		queryFn: () => api.get<PetBreedingResponse>("/api/pets/breeding"),
		queryKey: BREEDING_KEY,
	});

/** A pet with every pet it could have young with. */
export const usePetPartners = (petId: string | null) =>
	useQuery({
		enabled: petId !== null,
		queryFn: () => api.get<PetPartnersResponse>(`/api/pets/${petId}/partners`),
		queryKey: [...PETS_KEY, "partners", petId],
	});

/** The price of a litter and what the young can be. */
export const useBreedingOdds = (a: string | null, b: string | null) =>
	useQuery({
		enabled: a !== null && b !== null,
		queryFn: () =>
			api.get<PetBreedingOddsResponse>("/api/pets/breeding/odds", {
				a: a ?? "",
				b: b ?? "",
			}),
		queryKey: [...BREEDING_KEY, "odds", a, b],
	});

/** The egg goes straight onto the page. */
export function useBreedPets() {
	const client = useQueryClient();
	const refresh = useInvalidateInventory();
	return usePetWrite<BreedPetsRequest, BreedPetsResponse>(
		"breed",
		(body, options) =>
			withAdultCheck(
				() => api.post<BreedPetsResponse>("/api/pets/breeding", body, options),
				"arcade"
			),
		({ egg }) => {
			toast.success("Your pets have an egg");
			client.setQueryData<PetBreedingResponse>(BREEDING_KEY, {
				egg,
				now: egg.paidAt,
			});
			refresh();
		}
	);
}

export function useHatchBredEgg(
	onHatched: (pet: HatchBredEggResponse["pet"]) => void
) {
	const refresh = useInvalidateInventory();
	return usePetWrite<{ eggId: string }, HatchBredEggResponse>(
		"hatchBred",
		({ eggId }, options) =>
			withAdultCheck(
				() =>
					api.post<HatchBredEggResponse>(
						`/api/pets/breeding/${eggId}/hatch`,
						{},
						options
					),
				"arcade"
			),
		({ pet }) => {
			onHatched(pet);
			refresh();
		}
	);
}
