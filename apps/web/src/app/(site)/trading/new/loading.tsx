import { OfferBuilder } from "@/components/market/offer-builder/offer-builder";
import { SAMPLE_PARTNER } from "@/components/market/samples";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SampleSkeleton } from "@/components/site/skullet";

/**
 * A new trade offer while it loads: the real offer builder for a sample
 * partner, drawn as skeleton bones (the sample never shows).
 */
export default function NewTradeLoading() {
	return (
		<PageContainer>
			<SampleSkeleton id="trading-new" label="Loading the trade offer">
				<PageHeader
					description="Pick what each side gives. Nothing is held until your partner accepts."
					title={`Trading with ${SAMPLE_PARTNER.name}`}
				/>
				<OfferBuilder
					partner={SAMPLE_PARTNER}
					partnerRef={SAMPLE_PARTNER.steamId}
					secret="sample"
				/>
			</SampleSkeleton>
		</PageContainer>
	);
}
