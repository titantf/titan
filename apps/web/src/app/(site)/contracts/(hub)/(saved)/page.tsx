// The one Contracts page (titantf/titan#62). A bare /contracts opens the tab
// of the player's saved view (Market for visitors and players who saved
// none); each tab has its own address: /contracts/market, /contracts/side,
// /contracts/elite (the board, #1667) and /contracts/guild (#1655), its four
// big tabs, /contracts/daily, /contracts/campaign, /contracts/community and
// /contracts/team. Old
// `/contracts?kind=...` links are sent to their tab by next.config.ts; the few
// it cannot match (a mix of kinds, only a sort) are sent on here.
import type { Metadata, Route } from "next";
import { headers } from "next/headers";
import { permanentRedirect } from "next/navigation";
import { Suspense } from "react";

import { HubLoading } from "@/components/contracts-hub/hub-loading";
import { HubTab } from "@/components/contracts-hub/hub-route";
import { legacyContractsHref } from "@/components/contracts-hub/hub-tabs";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"The Contract market, side hustles, Elite Class and guild contracts, daily contracts that drop while you play, and campaigns, with the time left and the rewards.",
	path: "/contracts",
	title: "Contracts",
});

/**
 * No `loading.tsx` here: with one, the first HTML holds only the sample board,
 * and a slow phone measured and drew that before it could swap the real page
 * in (#1459). A click inside the site (a `fetch`) still gets it while the
 * board is read. Drawn as Market, the tab a bare /contracts opens.
 */
export default async function ContractsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const params = await searchParams;
	const legacy = legacyContractsHref(params);
	if (legacy) {
		permanentRedirect(legacy as Route);
	}
	const board = <HubTab params={params} tab="saved" />;
	const inSite = (await headers()).get("sec-fetch-dest") === "empty";
	return inSite ? (
		<Suspense fallback={<HubLoading tab="market" />}>{board}</Suspense>
	) : (
		board
	);
}
