// What titan.tf's HUD builder (packages/site) needs around it in the launcher:
// the site's address, TF2's fonts and the website's own query cache.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useEffect } from "react";

import { useBackOnline } from "../lib/connection";
import { loadGameFonts } from "../lib/game-fonts";
import { useSettings } from "../lib/queries";
import { setSiteOrigin } from "./links";

/** One cache, so the presets and the builder read TF2's placement once. */
const hudQueries = new QueryClient({
	defaultOptions: {
		mutations: { networkMode: "always" },
		queries: {
			networkMode: "always",
			refetchOnWindowFocus: false,
			retry: 1,
			staleTime: 15_000,
		},
	},
});

/** Only what failed: a HUD that is being built stays as it is. */
function readFailedAgain() {
	hudQueries
		.refetchQueries({
			predicate: (query) => query.state.status === "error",
			type: "active",
		})
		.catch(() => undefined);
}

export function HudSite({ children }: { children: ReactNode }) {
	const siteUrl = useSettings().data?.siteUrl;
	// The launcher's own reload doesn't reach this cache (#6211).
	useBackOnline(readFailedAgain);
	useEffect(() => {
		if (siteUrl) {
			setSiteOrigin(siteUrl);
		}
	}, [siteUrl]);
	useEffect(() => {
		loadGameFonts().catch(() => undefined);
	}, []);
	return (
		<QueryClientProvider client={hudQueries}>{children}</QueryClientProvider>
	);
}
