import { OfferCard } from "@/components/market/offer-card";
import { SAMPLE_OFFERS } from "@/components/market/samples";
import { TradingNav } from "@/components/market/trading-views";
import { ListSearch } from "@/components/site/list-search";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SampleSkeleton } from "@/components/site/skullet";

/**
 * Trade offers while they load: the real nav, search and offer cards, drawn
 * from sample offers as skeleton bones (the sample never shows).
 */
export default function TradingLoading() {
	return (
		<PageContainer>
			<SampleSkeleton id="trading" label="Loading trade offers">
				<PageHeader
					description="Send and receive offers of items, credits and gems. Offers expire after 2 weeks."
					title="Trade"
				/>
				<TradingNav view="received" />
				<div className="space-y-4">
					<ListSearch
						className="max-w-xl"
						label="Search received trade offers"
						placeholder="Search by player name, SteamID or message"
					/>
					<div className="space-y-3">
						{SAMPLE_OFFERS.map((offer) => (
							<OfferCard key={offer.id} offer={offer} />
						))}
					</div>
				</div>
			</SampleSkeleton>
		</PageContainer>
	);
}
