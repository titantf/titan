// The Campaign tab: the long-running contract sets that count on their own
// (the old challenges hub, `GET /api/challenges/hub`). The community contract
// and the legend hunt are the Community tab's (../../community).
import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";

import {
	hidesLinked,
	showOf,
} from "@/components/challenges/campaign/campaign-model";
import { ChallengesHub } from "@/components/challenges/challenges-hub";
import type { Hub } from "@/components/challenges/types";
import { ContractsHeader } from "@/components/contracts-hub/contracts-header";
import { TAB_HREF, TAB_LINE } from "@/components/contracts-hub/hub-tabs";
import { PageContainer } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetForPage } from "@/lib/api";
import {
	listHref,
	type PageSearchParams,
	paramOf,
	searchQueryOf,
} from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = pageMetadata({
	description: TAB_LINE.campaign,
	path: TAB_HREF.campaign,
	title: "Campaign contracts",
});

export default async function CampaignPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const params = await searchParams;
	const code = typeof params.code === "string" ? params.code : undefined;
	const set = paramOf(params, "set");
	const show = paramOf(params, "show");
	// The link they came with, so signing in opens the campaign it names.
	const back = listHref(TAB_HREF.campaign, {
		code,
		q: searchQueryOf(params),
		set,
		show,
	});
	const me = await getMe();
	const hub = me
		? await apiGetForPage<Hub>("/api/challenges/hub", undefined, {
				callbackURL: back,
			})
		: null;
	// A link to a campaign opens the filter that lists it (#1860).
	if (hub && !code && hidesLinked(hub, set, showOf(show))) {
		redirect(listHref(TAB_HREF.campaign, { set, show: "all" }) as Route);
	}

	return (
		<PageContainer>
			<ContractsHeader tab="campaign" />
			<div className="space-y-6">
				{hub ? (
					<ChallengesHub initial={hub} initialCode={code} />
				) : (
					<SignInRequired
						callbackURL={back}
						description="Follow your campaign progress across our servers and redeem event codes."
						title="Sign in to track campaigns"
					/>
				)}
			</div>
		</PageContainer>
	);
}
