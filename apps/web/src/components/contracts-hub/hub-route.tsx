// The server half of a hub tab of the Contracts page (Market, Side
// Hustle, Elite Class and Daily; Campaign has its own page): one read of
// `GET /api/progression/hub` with the tab's view, or the player's saved view
// when the URL holds none. The Handler stands in the banner of
// the board's tabs, and above the others (app/(site)/contracts/layout.tsx).
import type { ContractsHub } from "@hype/contracts/contracts-hub";

import { apiGet } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";

import { ContractsHubPage } from "./contracts-hub-page";
import { type ContractsTab, savedView, scopeView, tabOfView } from "./hub-tabs";
import {
	DEFAULT_VIEW,
	hasViewParams,
	viewFromQuery,
	viewToQuery,
} from "./hub-url";
import { SavedTabMerchant } from "./tabs-merchant";

const readHub = (qs: string) =>
	apiGet<ContractsHub>(`/api/progression/hub${qs ? `?${qs}` : ""}`);

/**
 * A hub tab. `tab: "saved"` is the bare /contracts: it opens the tab of the
 * player's saved view (Market for visitors and players who saved none), and
 * the page then shows that tab's address.
 */
export async function HubTab({
	params,
	tab: asked,
}: {
	params: PageSearchParams;
	tab: ContractsTab | "saved";
}) {
	const fromUrl = asked !== "saved" && hasViewParams(params);
	const urlView = viewFromQuery(params);
	const hub = await readHub(
		fromUrl ? viewToQuery(savedView(urlView, asked)) : "use=saved"
	);
	const saved = fromUrl ? null : (hub.view?.filter ?? null);
	let tab: ContractsTab;
	if (asked === "saved") {
		// Campaign has its own page: a saved campaign view opens Market.
		const last = tabOfView(saved);
		tab = last === "campaign" ? "market" : last;
	} else {
		tab = asked;
	}
	const initialView = scopeView(
		fromUrl ? urlView : (saved ?? DEFAULT_VIEW),
		tab
	);
	return (
		<>
			{asked === "saved" ? <SavedTabMerchant tab={tab} /> : null}
			<ContractsHubPage
				initial={hub}
				initialView={initialView}
				saved={saved}
				tab={tab}
			/>
		</>
	);
}
