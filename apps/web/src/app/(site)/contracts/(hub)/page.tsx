// The one Contracts page (titantf/titan#62). A bare /contracts opens the tab
// of the player's saved view (Daily for visitors and players who saved
// none); each tab has its own address: /contracts/daily, /contracts/campaign,
// /contracts/community and /contracts/bounties (the Contract market). Old `/contracts?kind=...`
// links are sent to their tab by next.config.ts; the few it cannot match (a
// mix of kinds, only a sort) are sent on here.
import type { Metadata, Route } from "next";
import { permanentRedirect } from "next/navigation";

import { HubTab } from "@/components/contracts-hub/hub-route";
import { legacyContractsHref } from "@/components/contracts-hub/hub-tabs";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Daily contracts that drop while you play, long-running campaign contracts and the Contract market: time left, progress and rewards, claimed right here.",
	path: "/contracts",
	title: "Contracts",
});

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
	return <HubTab params={params} tab="saved" />;
}
