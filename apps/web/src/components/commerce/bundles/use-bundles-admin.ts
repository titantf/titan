"use client";

import type {
	AdminBundles,
	BundleEdit,
	BundleItemSearch,
} from "@hype/contracts/shop-bundles";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { storedMeanwhile } from "@/lib/edit-conflict";
import { toast } from "@/lib/toast";

import { toastError } from "../use-api-error";

/** Staff API of the bundles (root); every write answers with all of them. */
const ADMIN_API = "/api/commerce/admin/bundles";
const ADMIN_KEY = ["commerce", "admin", "bundles"] as const;

export const useAdminBundles = () =>
	useQuery({
		queryFn: () => api.get<AdminBundles>(ADMIN_API),
		queryKey: ADMIN_KEY,
	});

/** Save what changed of a bundle; `id` null makes a new one of all fields. */
export function useSaveBundle(id: string | null) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	return useMutation({
		mutationFn: (input: BundleEdit) => {
			const init = { idempotencyKey: attempt.keyFor({ id, input }) };
			return id === null
				? api.post<AdminBundles>(ADMIN_API, input, init)
				: api.put<AdminBundles>(`${ADMIN_API}/${id}`, input, init);
		},
		onError: (error) => {
			attempt.settle(error);
			if (storedMeanwhile(error)) {
				queryClient.invalidateQueries({ queryKey: ADMIN_KEY });
			}
			toastError(error);
		},
		onSuccess: (view, { name }) => {
			attempt.reset();
			queryClient.setQueryData(ADMIN_KEY, view);
			// The shelves, the bundle's page and its items' windows.
			queryClient.invalidateQueries({ queryKey: ["commerce", "shop"] });
			queryClient.invalidateQueries({ queryKey: ["commerce", "item"] });
			const saved = view.bundles.find((bundle) => bundle.id === id);
			toast.success(saved ? `${saved.name} saved` : `${name} made`);
		},
	});
}

/** Items a bundle can hold (3+ characters of the name). */
export const useBundleItemSearch = (q: string) =>
	useQuery({
		enabled: q.length >= 3,
		queryFn: () => api.get<BundleItemSearch>(`${ADMIN_API}/items`, { q }),
		queryKey: [...ADMIN_KEY, "items", q],
		staleTime: 30_000,
	});
