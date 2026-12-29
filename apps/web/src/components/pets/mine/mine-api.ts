"use client";

// The requests of My pets (#4585). Feeding and selling several are saved jobs
// of the server (../../bulk-jobs): the toast follows them on every page.
import type {
	BulkJobStart,
	FeedPetsJobRequest,
	SellPetsJobRequest,
} from "@hype/contracts/bulk-jobs";
import type {
	AwayPetsResponse,
	FavouritePetsRequest,
	FavouritePetsResponse,
} from "@hype/contracts/pets/mine";
import { useMutation, useQuery } from "@tanstack/react-query";

import { isAdultGateClosed } from "@/components/age/adult-check";
import { useBulkStart } from "@/components/bulk-jobs/use-bulk-jobs";
import { useInvalidateInventory } from "@/components/inventory/hooks";
import { api, errorMessage } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { toast } from "@/lib/toast";

import { PETS_KEY, usePetWrite } from "../pet-api";

/** The pets on an expedition, in a stadium, for sale or in an auction. */
export const useAwayPets = () =>
	useQuery({
		queryFn: () => api.get<AwayPetsResponse>("/api/pets/mine/away"),
		queryKey: [...PETS_KEY, "away"],
	});

const favouriteWords = ({ favourite, updated }: FavouritePetsResponse) => {
	const pets =
		updated === 1 ? "Your pet is" : `${formatNumberFull(updated)} pets are`;
	return `${pets} ${favourite ? "a favourite now" : "no favourite any more"}`;
};

/** The heart on one pet or on several. */
export function useFavouritePets(onSaved?: () => void) {
	const refresh = useInvalidateInventory();
	return usePetWrite<FavouritePetsRequest, FavouritePetsResponse>(
		"favourite",
		(body, options) =>
			api.post<FavouritePetsResponse>(
				"/api/pets/mine/favourite",
				body,
				options
			),
		(answer) => {
			toast.success(favouriteWords(answer));
			onSaved?.();
			refresh();
		}
	);
}

/** A closed age gate has a window of its own. */
const failed = (error: unknown) => {
	if (!isAdultGateClosed(error)) {
		toast.error(errorMessage(error));
	}
};

/** One meal for each of these pets. */
export function useFeedPets(onStarted: () => void) {
	const start = useBulkStart<FeedPetsJobRequest>("/api/pets/mine/feed-jobs");
	return useMutation<BulkJobStart, Error, string[]>({
		mutationFn: (ids) => start({ ids }),
		onError: failed,
		onSuccess: ({ started }) => started && onStarted(),
	});
}

/** Each of these pets on the Market, for its own price. */
export function useSellPets(onStarted: () => void) {
	const start = useBulkStart<SellPetsJobRequest>("/api/pets/mine/sell-jobs");
	return useMutation<BulkJobStart, Error, SellPetsJobRequest["items"]>({
		mutationFn: (items) => start({ items }),
		onError: failed,
		onSuccess: ({ started }) => started && onStarted(),
	});
}
