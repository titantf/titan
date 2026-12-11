"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";

/**
 * "Try again" of a route error boundary. `reset()` alone re-renders the
 * cached RSC payload that holds the error, so after a transient API failure
 * of a server component it shows the same error again and never refetches.
 * Next passes `retry` (router.refresh() + reset() in a transition); this
 * falls back to the same when it is missing.
 */
export function useBoundaryRetry(
	reset: () => void,
	retry?: () => void
): () => void {
	const router = useRouter();
	return (
		retry ??
		(() =>
			startTransition(() => {
				router.refresh();
				reset();
			}))
	);
}
