"use client";

// The requests of a player's own pets (#1608). Every write is one attempt with
// its own key: sent again after a lost answer, it does not hatch a second egg
// or eat a second meal.
import type {
	FeedPetRequest,
	FeedPetResponse,
	PetLooksResponse,
	PetOddsResponse,
	PetsResponse,
	ReleasePetResponse,
	RenamePetRequest,
	RenamePetResponse,
	SetPetLookRequest,
	SetPetLookResponse,
	SetPetTitleRequest,
	SetPetTitleResponse,
} from "@hype/contracts/pets/api";
import { petEggFunction, petEggOf } from "@hype/contracts/pets/eggs";
import type { AwayPetsResponse } from "@hype/contracts/pets/mine";
import {
	specialEggFunction,
	specialEggOf,
} from "@hype/contracts/pets/special-eggs";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { isAdultGateClosed } from "@/components/age/adult-check";
import {
	INVENTORY_KEY,
	useInvalidateInventory,
	useInvalidateWithout,
} from "@/components/inventory/hooks";
import { isOldList } from "@/components/inventory/old-list";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { missingPets, ownPetIn, withRest } from "./pet-choice";
import { type PetAction, petRefusal } from "./pet-words";

/** Below the inventory's key: whatever changes the inventory reloads it. */
export const PETS_KEY = [...INVENTORY_KEY, "pets"] as const;

/** The first hundred pets, the worn one, and how much food there is. */
export const useOwnPets = (enabled = true) =>
	useQuery({
		enabled,
		queryFn: () => api.get<PetsResponse>("/api/pets", { page: 1 }),
		queryKey: PETS_KEY,
	});

/** The pets on an expedition, in a stadium, for sale or in an auction. */
export const useAwayPets = () =>
	useQuery({
		queryFn: () => api.get<AwayPetsResponse>("/api/pets/mine/away"),
		queryKey: [...PETS_KEY, "away"],
	});

/** Most pages of pets a picker reads: a thousand pets. */
const PICKER_PAGES = 10;

/**
 * Every pet, for a picker: the first page at once, then the others. `note`
 * says which pets are not in the list, null when all of them are. With
 * `wanted`, the id of one pet, the others are only read to find that one.
 * `error` is that of the first page; `restError` that of the others, which
 * `refetchRest` reads again.
 */
export function useEveryOwnPet(wanted?: string) {
	const first = useOwnPets();
	const found = wanted && first.data && ownPetIn(first.data, wanted);
	const all = found ? 1 : (first.data?.pages ?? 1);
	const pages = Math.min(all, PICKER_PAGES);
	const rest = useQuery({
		enabled: pages > 1,
		placeholderData: keepPreviousData,
		queryFn: () =>
			Promise.all(
				Array.from({ length: pages - 1 }, (_, at) =>
					api.get<PetsResponse>("/api/pets", { page: at + 2 })
				)
			),
		queryKey: [...PETS_KEY, "rest", pages],
	});
	const more = pages > 1 ? rest.data : undefined;
	const restError = pages > 1 && !more ? rest.error : null;
	return {
		data: first.data && withRest(first.data, more ?? []),
		error: first.error,
		loadingRest: rest.isLoading,
		note: missingPets({
			failed: restError !== null,
			loading: rest.isLoading,
			pages: all,
			read: more ? pages : 1,
		}),
		refetch: first.refetch,
		refetchRest: rest.refetch,
		restError,
	};
}

const LOOKS_KEY = [...PETS_KEY, "look"] as const;

/** The player skins a pet can be shown as (#366), read when they are shown. */
export const usePetLooks = (enabled: boolean) =>
	useQuery({
		enabled,
		queryFn: () => api.get<PetLooksResponse>("/api/pets/look"),
		queryKey: LOOKS_KEY,
	});

/**
 * The published odds of one kind of egg, by its item's function, read when they
 * are about to be shown. Without one: the egg the shop sells.
 */
export function usePetOdds(enabled: boolean, fn?: string | null) {
	const key = petEggOf(fn);
	const special = specialEggOf(fn);
	const egg = special
		? specialEggFunction(special)
		: key && petEggFunction(key);
	return useQuery({
		enabled,
		queryFn: () =>
			api.get<PetOddsResponse>("/api/pets/odds", egg ? { egg } : undefined),
		queryKey: ["pet-odds", egg],
		staleTime: 5 * 60_000,
	});
}

/**
 * Says why a write failed. When the server refused it, the page shows something
 * old (a stadium somebody just took, a pet that was fed in the game): `refresh`
 * reads it again. Nothing is said when the player closed the 18+ question.
 */
export function petWriteFailed(
	action: PetAction,
	error: unknown,
	refresh: () => void
): void {
	if (isAdultGateClosed(error)) {
		return;
	}
	toast.error(petRefusal(action, error));
	if (isOldList(error)) {
		refresh();
	}
}

/**
 * One write: a finished attempt frees its key, a lost answer keeps it. It stays
 * pending until what `onSuccess` returns is done.
 */
export function usePetWrite<Body, Answer>(
	action: PetAction,
	send: (body: Body, options: { idempotencyKey: string }) => Promise<Answer>,
	onSuccess: (answer: Answer) => unknown
) {
	const attempt = useAttemptKey();
	const refresh = useInvalidateInventory();
	return useMutation({
		mutationFn: async (body: Body) => {
			try {
				return await send(body, { idempotencyKey: attempt.keyFor(body) });
			} catch (error) {
				attempt.settle(error);
				throw error;
			}
		},
		onError: (error) => petWriteFailed(action, error, refresh),
		onSuccess: (answer) => {
			attempt.reset();
			return onSuccess(answer);
		},
	});
}

/** Busy until the page shows the meal: a second press would use up another. */
export function useFeedPet(petId: string) {
	const refresh = useInvalidateInventory();
	return usePetWrite<FeedPetRequest, FeedPetResponse>(
		"feed",
		(body, options) =>
			api.post<FeedPetResponse>(`/api/pets/${petId}/feed`, body, options),
		({ favourite, pet }) => {
			toast.success(
				favourite
					? `That is the favourite food of your ${pet.speciesName}`
					: `Your ${pet.speciesName} has eaten`
			);
			return refresh();
		}
	);
}

/** The answer goes straight into the open window; the worn pet is read again. */
export function useSetPetLook() {
	const client = useQueryClient();
	return usePetWrite<SetPetLookRequest, SetPetLookResponse>(
		"look",
		(body, options) =>
			api.put<SetPetLookResponse>("/api/pets/look", body, options),
		({ look }) => {
			toast.success(
				look === null ? "Your pet has its own look" : "Your pet has a new look"
			);
			client.setQueryData<PetLooksResponse>(
				LOOKS_KEY,
				(before) => before && { ...before, look }
			);
			client.invalidateQueries({ exact: true, queryKey: PETS_KEY });
		}
	);
}

export function useRenamePet(petId: string, onRenamed: () => void) {
	const refresh = useInvalidateInventory();
	return usePetWrite<RenamePetRequest, RenamePetResponse>(
		"name",
		(body, options) =>
			api.put<RenamePetResponse>(`/api/pets/${petId}/name`, body, options),
		({ pet }) => {
			toast.success(pet.name ? "Your pet has a new name" : "Name taken off");
			onRenamed();
			refresh();
		}
	);
}

/** Let a pet go for good (#3610). */
export function useReleasePet(petId: string, onReleased: () => void) {
	const petGone = useInvalidateWithout();
	return usePetWrite<Record<string, never>, ReleasePetResponse>(
		"release",
		(body, options) =>
			api.post<ReleasePetResponse>(`/api/pets/${petId}/release`, body, options),
		() => {
			toast.success("Your pet is free");
			onReleased();
			petGone(petId);
		}
	);
}

/** Put a title on this pet, move it here from another, or take it off (#1949). */
export function useSetPetTitle(petId: string, onSet: () => void) {
	const refresh = useInvalidateInventory();
	return usePetWrite<SetPetTitleRequest, SetPetTitleResponse>(
		"title",
		(body, options) =>
			api.put<SetPetTitleResponse>(`/api/pets/${petId}/title`, body, options),
		({ pet }) => {
			toast.success(pet.title ? "Your pet has a new title" : "Title taken off");
			onSet();
			refresh();
		}
	);
}
