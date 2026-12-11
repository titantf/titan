// Server markup of a client tree with the switches the API answered, seeded
// the way the root layout does it (createQueryClient, components/providers.tsx),
// signed out. `null` renders as if no answer came: every switched section is
// held off.
import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import { FEATURE_SWITCH_KEYS } from "@hype/contracts/feature-switches";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

/** Every switch set to `on`. */
export const allSwitches = (on: boolean): FeatureSwitches =>
	Object.fromEntries(
		FEATURE_SWITCH_KEYS.map((key) => [key, on])
	) as FeatureSwitches;

/** `node` rendered inside a query client seeded with `switches`. */
export function renderWithSwitches(
	node: ReactNode,
	switches: FeatureSwitches | null
): string {
	const client = createQueryClient({
		me: null,
		switches: switches ?? undefined,
	});
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>{node}</QueryClientProvider>
	);
}
