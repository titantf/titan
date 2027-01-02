"use client";

import {
	SPONSORED_PLUGIN_REVIEW_PATH,
	type SponsoredPluginReview,
	type SponsoredPluginReviewList,
	type SponsoredPluginSource,
} from "@hype/contracts/sponsored-plugin-uploads";
import {
	queryOptions,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";

import { api, errorMessage } from "@/lib/api-client";
import { changeLists } from "@/lib/instant-save";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { uploadsQuery } from "../plugin-uploads/upload-queries";

const POLL_MS = 60_000;
const REVIEWS_KEY = ["servers", "admin", "sponsored-plugins"] as const;

/** The plugins of sponsors that wait, oldest first, then the last decided. */
export const pluginReviewsQuery = queryOptions({
	queryFn: () =>
		api.get<SponsoredPluginReviewList>(SPONSORED_PLUGIN_REVIEW_PATH),
	queryKey: [...REVIEWS_KEY, "list"],
	refetchInterval: livePoll<SponsoredPluginReviewList>(() => POLL_MS),
});

/** One source file. It never changes, so it is read once. */
export const pluginSourceQuery = (id: string, index: number, open: boolean) =>
	queryOptions({
		enabled: open,
		queryFn: () =>
			api.get<SponsoredPluginSource>(
				`${SPONSORED_PLUGIN_REVIEW_PATH}/${id}/source/${index}`
			),
		queryKey: [...REVIEWS_KEY, "source", id, index],
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});

export const pluginFileHref = (id: string, index: number): string =>
	`${SPONSORED_PLUGIN_REVIEW_PATH}/${id}/files/${index}`;

/** One answer of staff; the lists are read again whatever came back. */
function useDecide<T>(
	{ id }: SponsoredPluginReview,
	path: "approve" | "refuse",
	done: (name: string) => string
) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (body: T) =>
			api.post<SponsoredPluginReview>(
				`${SPONSORED_PLUGIN_REVIEW_PATH}/${id}/${path}`,
				body
			),
		onError: (error) =>
			toast.error(errorMessage(error, "Your answer was not saved")),
		onSettled: () => {
			queryClient.invalidateQueries({
				queryKey: pluginReviewsQuery.queryKey,
			});
			queryClient.invalidateQueries({ queryKey: uploadsQuery.queryKey });
		},
		onSuccess: (saved) => {
			// Its buttons go now, so it can't be answered twice while the lists load.
			changeLists<SponsoredPluginReview>(
				queryClient,
				pluginReviewsQuery.queryKey,
				(item) => item.id === id,
				() => saved
			);
			toast.success(done(saved.name));
		},
	});
}

export const useApprovePlugin = (item: SponsoredPluginReview) =>
	useDecide<undefined>(
		item,
		"approve",
		(name) => `${name} goes to the sponsor's server at a map change.`
	);

export const useRefusePlugin = (item: SponsoredPluginReview) =>
	useDecide<{ reason: string }>(
		item,
		"refuse",
		(name) => `${name} was refused. The sponsor gets your reason.`
	);
