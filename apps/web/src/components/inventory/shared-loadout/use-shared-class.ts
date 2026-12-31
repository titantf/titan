"use client";

import type { TfClass } from "@hype/tf-stage";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

/**
 * The class a shared preset shows, started from the address (`?class=medic`),
 * else its first one, and how to pick another. Not from the server: Back
 * brings the page as it was first sent, while the address has the class picked
 * since.
 */
export function useSharedClass(
	path: string,
	filled: readonly TfClass[]
): [TfClass, (next: TfClass) => void] {
	const asked = useSearchParams().get("class");
	const [cls, setCls] = useState<TfClass>(
		() => filled.find((id) => id === asked) ?? filled[0] ?? "scout"
	);
	const pick = (next: TfClass) => {
		setCls(next);
		// The class stays on a reload and in a copied address.
		window.history.replaceState(null, "", `${path}?class=${next}`);
	};
	return [cls, pick];
}
