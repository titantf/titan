"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError } from "@/lib/api-client";
import { useAttemptKey as useSharedAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { refreshInventory } from "./refresh-inventory";

export const INVENTORY_KEY = ["inventory"] as const;

/** After copies left the inventory: like the one below, but they are not read again. */
export function useInvalidateWithout() {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	return (...gone: string[]) => {
		invalidateMe();
		// A site look that left the inventory (#933) can no longer be worn.
		for (const key of ["flair", "wardrobe"]) {
			queryClient.invalidateQueries({ queryKey: [key] }).catch(() => undefined);
		}
		return refreshInventory(queryClient, ...gone);
	};
}

/** Invalidate every inventory query (+ balances) after a mutation. */
export function useInvalidateInventory() {
	const invalidate = useInvalidateWithout();
	return () => invalidate();
}

export function toastError(error: unknown) {
	toast.error(
		error instanceof ApiError || error instanceof Error
			? error.message
			: "Something went wrong. Please try again."
	);
}

/** Debounced value (legacy search box waited 400 ms). */
export function useDebounced<T>(value: T, ms = 400): T {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const id = setTimeout(() => setDebounced(value), ms);
		return () => clearTimeout(id);
	}, [value, ms]);
	return debounced;
}

export async function copyToClipboard(text: string, label: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast.success(`${label} copied`, { description: text });
	} catch {
		toast.error("Could not access the clipboard", { description: text });
	}
}

/**
 * One Idempotency-Key per user attempt: a retry of the same attempt (after a
 * network error or timeout) reuses the key, so the server replays the result
 * instead of reporting the already-moved items as unavailable. Call `reset()`
 * when the attempt succeeded or its payload changed.
 */
export function useAttemptKey() {
	const attempt = useSharedAttemptKey();
	return { current: () => attempt.keyFor(null), reset: attempt.reset };
}
