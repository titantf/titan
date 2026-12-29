"use client";

import type {
	BuyBundleRequest,
	MyShopBundle,
	ShopBundle,
	ShopBundles,
} from "@hype/contracts/shop-bundles";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { useAttemptKeys, useInvalidateCommerce } from "../hooks";
import { changedPrice } from "../price-changed";
import type { PurchaseResult } from "../types";
import { toastBuyError } from "../use-api-error";

const BUNDLES_API = "/api/commerce/shop/bundles";
// Under ["commerce"]: a purchase refreshes them with the rest of the shop.
const BUNDLES_KEY = ["commerce", "shop", "bundles"] as const;
const mineKey = (slug: string) => [...BUNDLES_KEY, slug, "mine"] as const;

/**
 * Every bundle on sale: staff bundles first, then the profile themes. The shop
 * page gives the ones its front page shows (`frontBundles`) as `initial`.
 */
export const useBundles = (initial?: ShopBundles) =>
	useQuery({
		initialData: initial,
		queryFn: () => api.get<ShopBundles>(BUNDLES_API),
		queryKey: BUNDLES_KEY,
		retry: false,
	});

/** One bundle, first as the server page read it. */
export const useBundle = (initial: ShopBundle) =>
	useQuery({
		initialData: initial,
		queryFn: () => api.get<ShopBundle>(`${BUNDLES_API}/${initial.slug}`),
		queryKey: [...BUNDLES_KEY, initial.slug],
	});

/** What a bundle costs the signed-in player, and what they have of it. */
export function useMyBundle(slug: string, enabled = true) {
	const { data: me } = useMe();
	return useQuery({
		enabled: enabled && Boolean(me),
		queryFn: () => api.get<MyShopBundle>(`${BUNDLES_API}/${slug}/mine`),
		queryKey: mineKey(slug),
	});
}

/**
 * Buy what is missing of a bundle, in one step on the server. A retry after a
 * lost answer sends the same key, so it is never paid twice.
 */
export function useBuyBundle({ name, slug }: ShopBundle) {
	const queryClient = useQueryClient();
	const attempts = useAttemptKeys();
	const invalidate = useInvalidateCommerce();
	const scope = `bundle:${slug}`;
	return useMutation({
		mutationFn: (expectedPrice: number) =>
			api.post<PurchaseResult>(
				`${BUNDLES_API}/${slug}/buy`,
				{ expectedPrice } satisfies BuyBundleRequest,
				{ idempotencyKey: attempts.keyFor(scope, { expectedPrice }) }
			),
		onError: (error) => {
			const settled = attempts.settle(scope, error);
			const price = changedPrice(error);
			if (price !== null) {
				const mine = queryClient.setQueryData<MyShopBundle>(
					mineKey(slug),
					(old) => old && { ...old, price }
				);
				if (!mine) {
					// My price never loaded: ask again, or Buy offers the refused one.
					queryClient
						.invalidateQueries({ queryKey: mineKey(slug) })
						.catch(() => undefined);
				}
			} else if (settled) {
				invalidate().catch(() => undefined);
			}
			toastBuyError(error);
		},
		onSuccess: () => {
			attempts.done(scope);
			toast.success(`You have all of ${name}`, {
				description: "Everything is in your inventory.",
			});
			invalidate();
		},
	});
}
