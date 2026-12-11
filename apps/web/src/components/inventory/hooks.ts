"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError } from "@/lib/api-client";
import { useAttemptKey as useSharedAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

export const INVENTORY_KEY = ["inventory"] as const;

/** Invalidate every inventory query (+ balances) after a mutation. */
export function useInvalidateInventory() {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	return () => {
		invalidateMe();
		return queryClient.invalidateQueries({ queryKey: INVENTORY_KEY });
	};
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
