import { hasRole } from "@hype/auth/role-rank";
import type {
	MyServerBoosts,
	ServerBoostList,
} from "@hype/contracts/server-boosts-rules";
import type { Metadata } from "next";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import {
	BOOST_SERVER_PARAM,
	BOOSTS_DESCRIPTION,
	BOOSTS_HREF,
} from "@/components/servers/boosts/boosts-model";
import { BoostsView } from "@/components/servers/boosts/boosts-view";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { type PageSearchParams, paramOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = pageMetadata({
	description: BOOSTS_DESCRIPTION,
	path: BOOSTS_HREF,
	title: "Boosts",
});

const SERVER_ID = /^[a-f0-9]{24}$/i;

export default async function BoostsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const [params, me, initial] = await Promise.all([
		searchParams,
		getMe(),
		apiGetForPage<ServerBoostList>("/api/servers/boosts"),
	]);
	const mine = me
		? await apiGetForPage<MyServerBoosts>(
				"/api/servers/boosts/me",
				{},
				{ callbackURL: BOOSTS_HREF }
			)
		: null;
	const asked = paramOf(params, BOOST_SERVER_PARAM);
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([
					{ name: "Play", path: "/servers" },
					{ name: "Boosts", path: BOOSTS_HREF },
				])}
			/>
			<BackLink href="/servers">Play</BackLink>
			<PageHeader
				description="Boost a server and everyone on it earns more XP. More boosts raise its level."
				title="Boosts"
			/>
			<BoostsView
				initial={initial}
				mine={mine}
				picked={SERVER_ID.test(asked) ? asked : null}
				staff={hasRole(me?.user.role, "mod")}
			/>
		</PageContainer>
	);
}
