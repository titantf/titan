"use client";

import { useSyncExternalStore } from "react";

const subscribeNothing = () => () => undefined;

/** false during SSR and hydration, true once mounted in the browser. */
export function useHydrated(): boolean {
	return useSyncExternalStore(
		subscribeNothing,
		() => true,
		() => false
	);
}
