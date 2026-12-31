import { notFound } from "next/navigation";

import { MarketTabs } from "@/components/market/browse/market-tabs";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetForPage } from "@/lib/api";
import { getFeatureFlags } from "@/lib/feature-flags";
import { getMe } from "@/lib/session";

import { LiveAuctionHouse } from "./live-house";
import type { AuctionList } from "./types";
import {
	AUCTION_VIEWS,
	AUCTIONS_API,
	type AuctionScope,
	mayPutUp,
} from "./views";

/** Whose items are up, for the line under the title. */
function sellers(auctions: boolean, houseAuctions: boolean): string {
	if (!houseAuctions) {
		return "other players";
	}
	return auctions ? "other players and Titan" : "Titan";
}

/**
 * One page of the auction house (./views.ts). While the switches `auctions`
 * (players) and `houseAuctions` (Titan) are both off the API answers 404, and
 * so does the page, except for the two test accounts (mayPutUp). "My auctions"
 * is there only for who may put items up.
 */
export async function AuctionsPage({ scope }: { scope: AuctionScope }) {
	const { path } = AUCTION_VIEWS[scope];
	const { auctions, houseAuctions } = await getFeatureFlags();
	const playerAuctions = mayPutUp({ auctions, houseAuctions });
	if (scope === "mine" && !playerAuctions) {
		notFound();
	}
	const [me, initial] = await Promise.all([
		getMe(),
		apiGetForPage<AuctionList>(AUCTIONS_API, undefined, { callbackURL: path }),
	]);
	return (
		<PageContainer>
			<MarketTabs />
			<PageHeader
				description={`Bid credits on items from ${sellers(auctions, houseAuctions)}. Your bid is held until someone outbids you, and a bid in the last 5 minutes adds time.`}
				title="Auctions"
			/>
			{me || scope === "all" ? (
				<LiveAuctionHouse
					initial={initial}
					playerAuctions={playerAuctions}
					scope={scope}
					signedIn={Boolean(me)}
				/>
			) : (
				<SignInRequired
					callbackURL={path}
					description="Your bids and auctions belong to your account."
				/>
			)}
		</PageContainer>
	);
}
