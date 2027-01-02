// Legacy: battlepass.php?campaign=<url> (level reward track + my level/swords).
import { searchWords } from "@hype/contracts/search-words";
import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { CampaignHero } from "@/components/battlepass/campaign-hero";
import {
	countRewards,
	hasStarted,
	xpOnWay,
} from "@/components/battlepass/campaign-look";
import { CampaignPass } from "@/components/battlepass/campaign-pass";
import { searchLevels } from "@/components/progression/battlepass-search";
import type { BattlepassDetail } from "@/components/progression/types";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageContainer } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";
import {
	BATTLEPASS_SLUG_RE,
	battlepassName,
	battlepassSeo,
} from "@/lib/og/battlepass-model";
import { searchQueryOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";
import "@/battlepass.css";

async function load(slug: string) {
	if (!BATTLEPASS_SLUG_RE.test(slug)) {
		return null;
	}
	return await apiGetOrNull<BattlepassDetail>(
		`/api/progression/battlepass/${encodeURIComponent(slug)}`
	);
}

export async function generateMetadata({
	params,
}: PageProps<"/battlepass/[slug]">): Promise<Metadata> {
	const detail = await load((await params).slug);
	if (!detail) {
		return { title: "Battle pass not found" };
	}
	return pageMetadata({
		...battlepassSeo(detail),
		// opengraph-image.tsx next to this page draws the pass's card.
		image: null,
		path: `/battlepass/${detail.campaign.slug}`,
	});
}

export default async function BattlepassCampaignPage({
	params,
	searchParams,
}: PageProps<"/battlepass/[slug]">) {
	const [detail, search] = await Promise.all([
		params.then(({ slug }) => load(slug)),
		searchParams,
	]);
	if (!detail) {
		notFound();
	}
	const { campaign, progress } = detail;
	const query = searchQueryOf(search);
	const words = searchWords(query);
	const levels = searchLevels(detail.levels, query);
	const path = `/battlepass/${campaign.slug}` as Route;
	const now = Date.now();
	const reached = progress
		? Math.min(Math.max(0, progress.level), detail.maxLevel)
		: null;
	return (
		<PageContainer className="bpc-page">
			<JsonLd
				data={breadcrumbList([
					{ name: "Battle Pass", path: "/battlepass" },
					{ name: battlepassName(campaign), path },
				])}
			/>
			<BackLink href="/battlepass">All battle passes</BackLink>
			<CampaignHero
				campaign={campaign}
				maxLevel={detail.maxLevel}
				now={now}
				progress={progress}
				rewardCount={countRewards(detail.levels)}
			/>
			{detail.levels.length > 0 ? (
				<>
					<div className="bpc-find">
						<ListSearch
							label="Search rewards"
							placeholder="Search by name, rarity or tier"
						/>
						<SearchSummary
							clearHref={path}
							count={levels.length}
							noun={["tier", "tiers"]}
							query={words.length > 0 ? query : ""}
						/>
					</div>
					{levels.length === 0 ? (
						<NoMatches clearHref={path} query={query} what="rewards" />
					) : (
						<CampaignPass
							campaign={campaign}
							// Remount on a new search so the pass opens on its best match.
							key={query}
							levels={levels}
							maxLevel={detail.maxLevel}
							reached={reached}
							started={hasStarted(campaign, now)}
							xp={xpOnWay(campaign, progress, detail.maxLevel, now)}
						/>
					)}
				</>
			) : null}
		</PageContainer>
	);
}
