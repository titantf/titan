"use client";

import {
	SPONSORED_MAP_REVIEW_PATH,
	type SponsoredMapReview,
	type SponsoredMapReviewList,
} from "@hype/contracts/sponsored-map-uploads";
import type { MapAddPlaces } from "@hype/contracts/staff-map-adds";
import {
	queryOptions,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";

import { api, errorMessage } from "@/lib/api-client";
import { changeLists } from "@/lib/instant-save";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { useRefreshMapAdds } from "../map-adds/map-add-queries";

const CHECKING_POLL_MS = 10_000;
const IDLE_POLL_MS = 60_000;

const pollEvery = (list: SponsoredMapReviewList | undefined) =>
	list?.items.some(({ state }) => state === "checking")
		? CHECKING_POLL_MS
		: IDLE_POLL_MS;

/** The maps of sponsors that wait, oldest first, then the last ones decided. */
export const sponsoredReviewsQuery = queryOptions({
	queryFn: () => api.get<SponsoredMapReviewList>(SPONSORED_MAP_REVIEW_PATH),
	queryKey: ["servers", "admin", "sponsored-maps"],
	refetchInterval: livePoll<SponsoredMapReviewList>(pollEvery),
});

export const reviewFileHref = (id: string, name: string): string =>
	`${SPONSORED_MAP_REVIEW_PATH}/${id}/files/${encodeURIComponent(name)}`;

/** One answer of staff; the lists are read again whatever came back. */
function useDecide<T>(
	{ id }: SponsoredMapReview,
	path: "approve" | "refuse",
	done: (map: string) => string
) {
	const queryClient = useQueryClient();
	const refreshAdds = useRefreshMapAdds();
	return useMutation({
		mutationFn: (body: T) =>
			api.post<SponsoredMapReview>(
				`${SPONSORED_MAP_REVIEW_PATH}/${id}/${path}`,
				body
			),
		onError: (error) =>
			toast.error(errorMessage(error, "Your answer was not saved")),
		onSettled: () => {
			queryClient.invalidateQueries({
				queryKey: sponsoredReviewsQuery.queryKey,
			});
			refreshAdds();
		},
		onSuccess: (saved) => {
			// Its buttons go now, so it can't be answered twice while the lists load.
			changeLists<SponsoredMapReview>(
				queryClient,
				sponsoredReviewsQuery.queryKey,
				(item) => item.id === id,
				() => saved
			);
			toast.success(done(saved.map));
		},
	});
}

export const useApproveMap = (item: SponsoredMapReview) =>
	useDecide<MapAddPlaces>(
		item,
		"approve",
		(map) => `${map} is being added. Follow it in the list below.`
	);

export const useRefuseMap = (item: SponsoredMapReview) =>
	useDecide<{ reason: string }>(
		item,
		"refuse",
		(map) => `${map} was refused. The sponsor gets your reason.`
	);
