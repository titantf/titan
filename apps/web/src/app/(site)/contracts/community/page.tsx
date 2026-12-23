// The Community tab (#1504): the week's community contract, one goal for
// everyone on the servers, with what each place earns and the weeks before.
import type { Metadata } from "next";

import { CommunityCard } from "@/components/challenges/community-card";
import type { CommunityOverview } from "@/components/challenges/types";
import { ContractsHeader } from "@/components/contracts-hub/contracts-header";
import { TAB_HREF, TAB_LINE } from "@/components/contracts-hub/hub-tabs";
import { HandlerFact } from "@/components/merchants/handler-fact";
import { communityFact } from "@/components/merchants/handler-facts";
import { PageContainer } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description: TAB_LINE.community,
	path: TAB_HREF.community,
	title: "Community contract",
});

export default async function CommunityContractPage() {
	const data = await apiGet<CommunityOverview>("/api/challenges/community");
	return (
		<PageContainer className="space-y-6">
			<ContractsHeader tab="community" />
			<CommunityCard data={data} />
			<HandlerFact fact={communityFact(data)} topic="community" />
		</PageContainer>
	);
}
