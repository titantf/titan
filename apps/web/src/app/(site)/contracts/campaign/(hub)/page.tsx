// The Campaign tab: the long-running contract sets that count on their own
// (the old challenges hub, `GET /api/challenges/hub`) and the legend hunt
// while one is open. The community contract is its own tab (../../community).
import {
	frontLegend,
	type LegendsHunt,
	nextLegend,
} from "@hype/contracts/legends-hunt";
import type { Metadata } from "next";

import { ChallengesHub } from "@/components/challenges/challenges-hub";
import type { Hub } from "@/components/challenges/types";
import { ContractsHeader } from "@/components/contracts-hub/contracts-header";
import { TAB_HREF, TAB_LINE } from "@/components/contracts-hub/hub-tabs";
import { LegendsContractCard } from "@/components/contracts-hub/legends-contract-card";
import { LegendsBanner } from "@/components/legends/legends-banner";
import { PageContainer } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetForPage } from "@/lib/api";
import { getLegendsHunt } from "@/lib/legends-hunt";
import { type PageSearchParams, searchQueryOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = pageMetadata({
	description: TAB_LINE.campaign,
	path: TAB_HREF.campaign,
	title: "Campaign contracts",
});

/**
 * The legend hunt while one is open: its community contract card while a
 * legend is awake or next, else (all beaten or got away) its strip to the
 * update page.
 */
function HuntBanner({ hunt }: { hunt: LegendsHunt | null }) {
	if (!hunt) {
		return null;
	}
	if (frontLegend(hunt.legends) ?? nextLegend(hunt.legends)) {
		return <LegendsContractCard hunt={hunt} />;
	}
	return <LegendsBanner hunt={hunt} nowMs={Date.now()} />;
}

export default async function CampaignPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const params = await searchParams;
	const code = typeof params.code === "string" ? params.code : undefined;
	const back = code
		? `${TAB_HREF.campaign}?code=${encodeURIComponent(code)}`
		: TAB_HREF.campaign;
	const me = await getMe();
	const [hub, hunt] = await Promise.all([
		me
			? apiGetForPage<Hub>("/api/challenges/hub", undefined, {
					callbackURL: back,
				})
			: null,
		getLegendsHunt(),
	]);

	return (
		<PageContainer className="space-y-6">
			<ContractsHeader tab="campaign" />
			<HuntBanner hunt={hunt} />
			{hub ? (
				<ChallengesHub
					initial={hub}
					initialCode={code}
					query={searchQueryOf(params)}
				/>
			) : (
				<SignInRequired
					callbackURL={back}
					description="Follow your campaign progress across our servers and redeem event codes."
					title="Sign in to track campaigns"
				/>
			)}
		</PageContainer>
	);
}
