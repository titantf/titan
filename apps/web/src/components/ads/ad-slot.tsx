import { INGAME_HEADER } from "@hype/contracts/ingame";
import { cookies, headers } from "next/headers";

import { adFor, adNetwork } from "@/lib/ads";
import { inLauncher } from "@/lib/launcher-shell";
import { getMe } from "@/lib/session";

import { AdBox } from "./ad-box";

/**
 * The page's one ad (titantf/titan#953), for the pages in `AD_PLACES`
 * (lib/ads.ts). The server decides, so a viewer who gets no ad gets nothing
 * at all: no box, no label and no network script. That is everyone while no
 * network is set up.
 */
export async function AdSlot() {
	const network = adNetwork();
	if (!network) {
		return null;
	}
	const [cookieStore, headerStore, viewer] = await Promise.all([
		cookies(),
		headers(),
		// The API did not answer: nobody knows who this is, so no ad.
		getMe().catch(() => null),
	]);
	const ad = adFor({
		ingame: headerStore.get(INGAME_HEADER) === "1",
		launcher: inLauncher(cookieStore),
		network,
		requestPath: headerStore.get("x-request-path"),
		viewer,
	});
	return ad ? <AdBox id={ad.id} network={ad.network} /> : null;
}
