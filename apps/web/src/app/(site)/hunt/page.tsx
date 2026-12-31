import { HUNT_CARDS, HUNT_PATH, type HuntAnswer } from "@hype/contracts/hunt";
import type { Metadata } from "next";

import { HuntPage } from "@/components/hunt/hunt-page";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Nine cards are hidden on Titan's Team Fortress 2 servers, one after the other. Follow the clues, find them, trade for them, and win by holding all nine.",
	// opengraph-image.tsx next to this page draws the cards as they are now.
	image: null,
	path: HUNT_PATH,
	title: "The Hunt",
});

/** The Hunt (#387): the one that runs, else the last one somebody won. */
export default async function HuntRoute() {
	const initial = await apiGet<HuntAnswer>("/api/hunt").catch(() => null);
	return (
		<PageContainer>
			<JsonLd data={breadcrumbList([{ name: "The Hunt", path: HUNT_PATH }])} />
			<PageHeader
				description="Nine cards, one winner: be the first to hold them all."
				title="The Hunt"
			/>
			<HuntPage cards={HUNT_CARDS} initial={initial} />
		</PageContainer>
	);
}
